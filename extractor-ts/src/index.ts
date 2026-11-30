import {
  CallExpression,
  Node,
  ObjectLiteralElementLike,
  Project,
  SyntaxKind,
  VariableDeclaration,
  VariableDeclarationKind,
} from "ts-morph";
import { writeFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { fieldsReadBy } from "./fields.js";

type UrlKind = "literal" | "template" | "dynamic";

interface ConsumedCall {
  method: string;
  url: string | null;
  urlKind: UrlKind;
  file: string;
  line: number;
  confidence: number;
  fieldsRead: string[];
}

interface ConsumptionGraph {
  version: 1;
  extractor: "ts";
  calls: ConsumedCall[];
}

// Glob patterns need forward slashes, even on Windows.
const toPosix = (path: string): string => path.split(sep).join("/");

const FETCH_NAMES = new Set(["fetch", "window.fetch", "globalThis.fetch", "self.fetch"]);

function isFetchCall(call: CallExpression): boolean {
  return FETCH_NAMES.has(call.getExpression().getText());
}

interface ResolvedUrl {
  url: string | null;
  kind: UrlKind;
  confidence: number;
}

// A URL is rebuilt from pieces: fixed text and parameters we could not resolve.
type Part =
  | { kind: "text"; value: string }
  | { kind: "param"; name: string; plain: boolean };

const MAX_DEPTH = 8;

// Calls that only convert a value, so the URL piece is still "that value".
const TRANSPARENT_CALLS = new Set(["encodeURIComponent", "encodeURI", "String"]);
const DYNAMIC: ResolvedUrl = { url: null, kind: "dynamic", confidence: 0.0 };

// Expressions (as written in the source) that hold the server address, e.g. "this.getBaseURL()".
// They are not part of the API path, so they resolve to empty text.
const settings = { baseUrlExpressions: new Set<string>() };

// "https://host/x" or "//host/x": a different server, so it cannot be compared with the backend's paths.
const ABSOLUTE_URL = /^([a-z][a-z0-9+.-]*:)?\/\//i;

// The name only helps humans read the report: paths are matched by position, not by name.
function paramFor(expression: Node): Part {
  if (Node.isIdentifier(expression)) {
    return { kind: "param", name: expression.getText(), plain: true };
  }
  if (Node.isPropertyAccessExpression(expression)) {
    return { kind: "param", name: expression.getName(), plain: true };
  }
  return { kind: "param", name: "param", plain: false };
}

// "?page=2", "&x=1" or nothing: the part of a URL that is not the path.
function isQueryOrEmpty(parts: Part[]): boolean {
  const first = parts.find((part) => !(part.kind === "text" && part.value === ""));
  if (!first) return true;
  return first.kind === "text" && (first.value.startsWith("?") || first.value.startsWith("&"));
}

// Backend specs describe paths, not query strings, so everything after "?" is dropped.
function stripQuery(parts: Part[]): Part[] {
  const kept: Part[] = [];
  for (const part of parts) {
    if (part.kind === "text" && part.value.includes("?")) {
      kept.push({ kind: "text", value: part.value.split("?")[0] });
      break;
    }
    kept.push(part);
  }
  return kept;
}

// A `let` is only safe to follow when it never changes the path: later `+=` must append
// query strings, and `=` is allowed only for variables that hold nothing but a query string.
function changesThePath(declaration: VariableDeclaration, depth: number): boolean {
  const initializer = declaration.getInitializer();
  const startsAsQuery = initializer ? isQueryOrEmpty(toParts(initializer, depth + 1)) : false;

  for (const reference of declaration.findReferencesAsNodes()) {
    const assignment = reference.getParent();
    if (!assignment || !Node.isBinaryExpression(assignment) || assignment.getLeft() !== reference) continue;

    const operator = assignment.getOperatorToken().getKind();
    if (operator === SyntaxKind.PlusEqualsToken) {
      if (!isQueryOrEmpty(toParts(assignment.getRight(), depth + 1))) return true;
    } else if (operator === SyntaxKind.EqualsToken) {
      if (!startsAsQuery || !isQueryOrEmpty(toParts(assignment.getRight(), depth + 1))) return true;
    } else if (operator >= SyntaxKind.FirstAssignment && operator <= SyntaxKind.LastAssignment) {
      return true;
    }
  }
  return false;
}

function toParts(node: Node, depth: number): Part[] {
  if (depth > MAX_DEPTH) return [paramFor(node)];

  if (settings.baseUrlExpressions.has(node.getText())) {
    return [{ kind: "text", value: "" }];
  }

  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) {
    return [{ kind: "text", value: node.getLiteralText() }];
  }

  if (Node.isParenthesizedExpression(node)) {
    return toParts(node.getExpression(), depth + 1);
  }

  if (Node.isTemplateExpression(node)) {
    const parts: Part[] = [{ kind: "text", value: node.getHead().getLiteralText() }];
    for (const span of node.getTemplateSpans()) {
      parts.push(...toParts(span.getExpression(), depth + 1));
      parts.push({ kind: "text", value: span.getLiteral().getLiteralText() });
    }
    return parts;
  }

  if (Node.isBinaryExpression(node) && node.getOperatorToken().getKind() === SyntaxKind.PlusToken) {
    return [...toParts(node.getLeft(), depth + 1), ...toParts(node.getRight(), depth + 1)];
  }

  // cond ? "?a=1" : "" is an optional query string. Mark where the query starts.
  if (Node.isConditionalExpression(node)) {
    const whenTrue = toParts(node.getWhenTrue(), depth + 1);
    const whenFalse = toParts(node.getWhenFalse(), depth + 1);
    if (isQueryOrEmpty(whenTrue) && isQueryOrEmpty(whenFalse)) {
      return [{ kind: "text", value: "?" }];
    }
  }

  // value || "0" and value ?? "0" are still a single path segment.
  if (Node.isBinaryExpression(node)) {
    const operator = node.getOperatorToken().getKind();
    const isFallback = operator === SyntaxKind.BarBarToken || operator === SyntaxKind.QuestionQuestionToken;
    const left = node.getLeft();
    if (isFallback && Node.isStringLiteral(node.getRight()) && (Node.isIdentifier(left) || Node.isPropertyAccessExpression(left))) {
      return [paramFor(left)];
    }
  }

  if (Node.isCallExpression(node) && TRANSPARENT_CALLS.has(node.getExpression().getText())) {
    const [argument] = node.getArguments();
    if (argument) return toParts(argument, depth + 1);
  }

  // this.teamPath() or buildPath(): follow the function when it has a single return.
  if (Node.isCallExpression(node)) {
    const callee = node.getExpression().getSymbol()?.getValueDeclaration();
    if (callee && (Node.isMethodDeclaration(callee) || Node.isFunctionDeclaration(callee))) {
      const returns = callee.getBody()?.getDescendantsOfKind(SyntaxKind.ReturnStatement) ?? [];
      const returned = returns.length === 1 ? returns[0].getExpression() : undefined;
      if (returned) return toParts(returned, depth + 1);
    }
  }

  if (Node.isIdentifier(node)) {
    // A local variable holding a URL: follow it to its initializer.
    let symbol = node.getSymbol();
    if (symbol?.isAlias()) symbol = symbol.getAliasedSymbol() ?? symbol; // imported from another file
    const declaration = symbol?.getValueDeclaration();
    if (declaration && Node.isVariableDeclaration(declaration)) {
      const initializer = declaration.getInitializer();
      const kind = declaration.getVariableStatement()?.getDeclarationKind();
      if (initializer && kind === VariableDeclarationKind.Const) {
        return toParts(initializer, depth + 1);
      }
      if (initializer && kind === VariableDeclarationKind.Let && !changesThePath(declaration, depth)) {
        return toParts(initializer, depth + 1);
      }
    }
  }

  return [paramFor(node)];
}

function resolveParts(rawParts: Part[]): ResolvedUrl {
  const parts = stripQuery(rawParts);

  // A URL that starts with something unknown (a variable we cannot follow) could be any path at all,
  // and one without any fixed text has nothing to match against the backend.
  const first = parts.find((part) => !(part.kind === "text" && part.value === ""));
  if (!first || first.kind === "param") return DYNAMIC;
  if (ABSOLUTE_URL.test(first.value)) return DYNAMIC;

  const url = parts.map((part) => (part.kind === "text" ? part.value : `{${part.name}}`)).join("");
  const params = parts.filter((part) => part.kind === "param");
  const confidence = params.length === 0 ? 0.9 : params.every((part) => part.plain) ? 0.8 : 0.5;
  return { url, kind: "template", confidence };
}

function resolveUrl(arg: Node | undefined): ResolvedUrl {
  if (!arg) return DYNAMIC;

  if (Node.isStringLiteral(arg) || Node.isNoSubstitutionTemplateLiteral(arg)) {
    const text = arg.getLiteralText();
    return ABSOLUTE_URL.test(text) ? DYNAMIC : { url: text, kind: "literal", confidence: 1.0 };
  }

  return resolveParts(toParts(arg, 0));
}

// null means "there is an options argument we cannot fully read, so the method may be hidden in it".
function methodOf(call: CallExpression): string | null {
  const options = call.getArguments()[1];
  if (!options) return "GET";
  if (!Node.isObjectLiteralExpression(options)) return null;

  let method = "GET";
  for (const property of options.getProperties()) {
    if (Node.isSpreadAssignment(property)) return null;

    if (Node.isShorthandPropertyAssignment(property)) {
      if (property.getName() === "method") return null;
      continue;
    }

    if (Node.isPropertyAssignment(property)) {
      const nameNode = property.getNameNode();
      if (Node.isComputedPropertyName(nameNode)) return null;

      const name = nameNode.getText().replace(/^["']|["']$/g, "");
      if (name !== "method") continue;

      const value = property.getInitializer();
      if (!value || !Node.isStringLiteral(value)) return null;
      method = value.getLiteralText().toUpperCase();
    }
  }
  return method;
}

interface HttpCall {
  method: string | null; // null: the method could not be read
  url: ResolvedUrl;
}

const UNREADABLE: HttpCall = { method: null, url: DYNAMIC };

function readFetch(call: CallExpression): HttpCall | null {
  if (!isFetchCall(call)) return null;

  const method = methodOf(call);
  return { method, url: method === null ? DYNAMIC : resolveUrl(call.getArguments()[0]) };
}

// ---- axios -----------------------------------------------------------------------------------

const AXIOS_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);
const METHODS_WITH_BODY = new Set(["post", "put", "patch"]);
const UNKNOWN_BASE: Part[] = [{ kind: "param", name: "baseURL", plain: false }];

function keyOf(property: ObjectLiteralElementLike): string | null {
  if (Node.isShorthandPropertyAssignment(property)) return property.getName();
  if (Node.isPropertyAssignment(property)) {
    const nameNode = property.getNameNode();
    if (Node.isComputedPropertyName(nameNode)) return null;
    return nameNode.getText().replace(/^["']|["']$/g, "");
  }
  return null;
}

function valueNodeOf(property: ObjectLiteralElementLike): Node | undefined {
  if (Node.isShorthandPropertyAssignment(property)) return property.getNameNode();
  if (Node.isPropertyAssignment(property)) return property.getInitializer();
  return undefined;
}

// A spread or a computed key may hide any option, so the object cannot be fully read.
function hidesOptions(property: ObjectLiteralElementLike): boolean {
  if (Node.isSpreadAssignment(property)) return true;
  return (Node.isPropertyAssignment(property) || Node.isShorthandPropertyAssignment(property)) && keyOf(property) === null;
}

// The baseURL given to axios.create({ baseURL }), or null when there is none.
function baseOfCreate(create: CallExpression): Part[] | null {
  const config = create.getArguments()[0];
  if (!config) return null;
  if (!Node.isObjectLiteralExpression(config)) return UNKNOWN_BASE;

  let base: Part[] | null = null;
  for (const property of config.getProperties()) {
    if (hidesOptions(property)) return UNKNOWN_BASE;
    if (keyOf(property) !== "baseURL") continue;

    const value = valueNodeOf(property);
    base = value ? toParts(value, 0) : UNKNOWN_BASE;
  }
  return base;
}

// A per-request config such as { baseURL: "/v2" } replaces the instance's baseURL.
function overrideBase(config: Node | undefined, base: Part[] | null): Part[] | null {
  if (!config || !Node.isObjectLiteralExpression(config)) return base;

  let result = base;
  for (const property of config.getProperties()) {
    if (hidesOptions(property)) return UNKNOWN_BASE;
    if (keyOf(property) !== "baseURL") continue;

    const value = valueNodeOf(property);
    result = value ? toParts(value, 0) : UNKNOWN_BASE;
  }
  return result;
}

interface AxiosTarget {
  base: Part[] | null;
}

// Is this expression axios itself, or an instance made with axios.create(...)?
function axiosTarget(expression: Node): AxiosTarget | null {
  if (!Node.isIdentifier(expression)) return null;

  let symbol = expression.getSymbol();
  if (symbol?.isAlias()) symbol = symbol.getAliasedSymbol() ?? symbol; // imported from another file
  const declaration = symbol?.getValueDeclaration();

  if (declaration && Node.isVariableDeclaration(declaration)) {
    const initializer = declaration.getInitializer();
    if (initializer && Node.isCallExpression(initializer) && initializer.getExpression().getText() === "axios.create") {
      return { base: baseOfCreate(initializer) };
    }
  }
  return expression.getText() === "axios" ? { base: null } : null;
}

// axios joins baseURL and url with exactly one slash, unless the url is absolute.
function joinUrl(base: Part[] | null, url: Part[]): Part[] {
  if (base === null) return url;

  const first = url.find((part) => !(part.kind === "text" && part.value === ""));
  if (first?.kind === "text" && ABSOLUTE_URL.test(first.value)) return url;

  const head = [...base];
  const last = head[head.length - 1];
  if (last?.kind === "text") head[head.length - 1] = { kind: "text", value: last.value.replace(/\/+$/, "") };

  const tail = [...url];
  if (tail[0]?.kind === "text") tail[0] = { kind: "text", value: tail[0].value.replace(/^\/+/, "") };

  return [...head, { kind: "text", value: "/" }, ...tail];
}

// axios.get(url, config) and api.post(url, data, config)
function axiosShortcut(call: CallExpression, name: string, base: Part[] | null): HttpCall {
  const args = call.getArguments();
  const urlArg = args[0];
  if (!urlArg) return { method: name.toUpperCase(), url: DYNAMIC };

  const effectiveBase = overrideBase(args[METHODS_WITH_BODY.has(name) ? 2 : 1], base);
  const url = effectiveBase === null ? resolveUrl(urlArg) : resolveParts(joinUrl(effectiveBase, toParts(urlArg, 0)));
  return { method: name.toUpperCase(), url };
}

// axios({ url, method, baseURL }) and api.request({ ... })
function axiosConfig(config: Node | undefined, base: Part[] | null): HttpCall {
  if (!config || !Node.isObjectLiteralExpression(config)) return UNREADABLE;

  let method: string | null = "GET";
  let urlNode: Node | undefined;
  let effectiveBase = base;

  for (const property of config.getProperties()) {
    if (hidesOptions(property)) return UNREADABLE;

    const key = keyOf(property);
    const value = valueNodeOf(property);
    if (key === "method") {
      method = value && Node.isStringLiteral(value) ? value.getLiteralText().toUpperCase() : null;
    } else if (key === "url") {
      urlNode = value;
    } else if (key === "baseURL") {
      effectiveBase = value ? toParts(value, 0) : UNKNOWN_BASE;
    }
  }

  if (method === null) return UNREADABLE;
  if (!urlNode) return { method, url: DYNAMIC };

  const url = effectiveBase === null ? resolveUrl(urlNode) : resolveParts(joinUrl(effectiveBase, toParts(urlNode, 0)));
  return { method, url };
}

function readAxios(call: CallExpression): HttpCall | null {
  const callee = call.getExpression();

  if (Node.isPropertyAccessExpression(callee)) {
    const name = callee.getName();
    if (!AXIOS_METHODS.has(name) && name !== "request") return null; // cheap check before the symbol lookup

    const target = axiosTarget(callee.getExpression());
    if (!target) return null;
    return name === "request" ? axiosConfig(call.getArguments()[0], target.base) : axiosShortcut(call, name, target.base);
  }

  if (Node.isIdentifier(callee)) {
    const target = axiosTarget(callee);
    if (target) return axiosConfig(call.getArguments()[0], target.base);
  }
  return null;
}

function extract(directory: string): ConsumptionGraph {
  const root = resolve(directory);
  const posixRoot = toPosix(root);

  const project = new Project({ skipAddingFilesFromTsConfig: true });
  project.addSourceFilesAtPaths([
    `${posixRoot}/**/*.{ts,tsx}`,
    `!${posixRoot}/**/node_modules/**`,
    `!${posixRoot}/**/*.d.ts`,
  ]);

  const calls: ConsumedCall[] = [];
  for (const sourceFile of project.getSourceFiles()) {
    for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const fetched = readFetch(call);
      const found = fetched ?? readAxios(call);
      if (!found) continue;

      calls.push({
        method: found.method ?? "UNKNOWN",
        url: found.url.url,
        urlKind: found.url.kind,
        file: toPosix(relative(root, sourceFile.getFilePath())),
        line: call.getStartLineNumber(),
        confidence: found.url.confidence,
        fieldsRead: found.url.url === null ? [] : fieldsReadBy(call, fetched ? "fetch" : "axios"),
      });
    }
  }

  return { version: 1, extractor: "ts", calls };
}

interface Args {
  directory?: string;
  outputFile?: string;
  baseUrls: string[];
}

function parseArgs(argv: string[]): Args {
  const positional: string[] = [];
  const baseUrls: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--base-url") {
      const value = argv[++i];
      if (!value) {
        console.error("--base-url needs a value");
        process.exit(2);
      }
      baseUrls.push(value);
    } else {
      positional.push(argv[i]);
    }
  }
  return { directory: positional[0], outputFile: positional[1], baseUrls };
}

function main(): void {
  const { directory, outputFile, baseUrls } = parseArgs(process.argv.slice(2));
  if (!directory) {
    console.error('usage: rift-extractor-ts <frontend-directory> [output.json] [--base-url "<expression>"]...');
    process.exit(2);
  }

  baseUrls.forEach((expression) => settings.baseUrlExpressions.add(expression));

  const json = JSON.stringify(extract(directory), null, 2);
  if (outputFile) {
    writeFileSync(outputFile, json);
  } else {
    console.log(json);
  }
}

main();