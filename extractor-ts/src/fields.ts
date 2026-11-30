import {
  BindingElement,
  CallExpression,
  Node,
  SyntaxKind,
  VariableDeclaration,
  VariableDeclarationKind,
} from "ts-morph";

export type Client = "fetch" | "axios";

// Where the parsed response body lives in the code: an expression whose value is the body,
// or a name (variable, parameter or destructuring pattern) that holds it.
type Root = { kind: "expr"; node: Node } | { kind: "name"; node: Node };

const MAX_DEPTH = 6;

// Members every array, string or object has: reading them is not reading a field of the response.
const BUILT_IN_MEMBERS = new Set([
  "length", "map", "filter", "forEach", "find", "findIndex", "findLast", "findLastIndex", "some", "every",
  "reduce", "reduceRight", "flat", "flatMap", "slice", "splice", "concat", "join", "includes", "indexOf",
  "lastIndexOf", "push", "pop", "shift", "unshift", "sort", "reverse", "fill", "keys", "values", "entries",
  "at", "toSorted", "toReversed", "toSpliced", "with", "copyWithin",
  "toString", "toJSON", "valueOf", "toLocaleString", "hasOwnProperty", "isPrototypeOf",
  "propertyIsEnumerable", "constructor",
]);

const ITEM_CALLBACKS = new Set(["map", "forEach", "filter", "find", "findLast", "findIndex", "findLastIndex", "some", "every", "flatMap"]);
const KEEPS_THE_LIST = new Set(["filter", "slice", "sort", "reverse", "toSorted", "toReversed"]);
const RETURNS_AN_ITEM = new Set(["find", "findLast", "at"]);

/**
 * The fields of the response body that the code around this call reads.
 *
 * A field of the body is written "name"; a field of the items of a list body is written "[].name".
 * Only what is read in the same function is seen: when the body is returned or passed on, what
 * happens next is not followed, so this can miss fields but never invents one.
 */
export function fieldsReadBy(call: CallExpression, client: Client): string[] {
  const reads = new Set<string>();
  for (const response of responseRoots(call)) {
    const bodies = client === "axios" ? axiosBodies(response) : fetchBodies(response);
    for (const body of bodies) collect(body, "", reads, 0);
  }
  return [...reads].sort();
}

// ---- finding the body -------------------------------------------------------------------------

// The value of `await fetch(...)`, or the parameter of `fetch(...).then(cb)`: the response object.
function responseRoots(call: CallExpression): Root[] {
  const outer = outermost(call);
  const parent = outer.getParent();

  if (parent && Node.isAwaitExpression(parent)) return [{ kind: "expr", node: parent }];

  if (parent && Node.isPropertyAccessExpression(parent) && parent.getName() === "then" && parent.getExpression() === outer) {
    const thenCall = parent.getParent();
    if (thenCall && Node.isCallExpression(thenCall) && thenCall.getExpression() === parent) {
      const name = firstParameterName(thenCall.getArguments()[0]);
      if (name) return [{ kind: "name", node: name }];
    }
  }
  return [];
}

// fetch: the body is what `response.json()` produces.
function fetchBodies(response: Root): Root[] {
  const bodies: Root[] = [];
  for (const occurrence of responseOccurrences(response)) {
    const json = jsonCallOn(occurrence);
    if (json) bodies.push(...bodyOfJsonCall(json));
  }
  return bodies;
}

// axios: the body is `response.data`.
function axiosBodies(response: Root): Root[] {
  const pattern = patternOf(response);
  if (pattern) {
    // const { data } = await axios.get(...)   or   .then(({ data }) => ...)
    return pattern
      .getElements()
      .filter((element) => keyOfElement(element) === "data")
      .map((element) => ({ kind: "name", node: element.getNameNode() }) as Root);
  }

  const bodies: Root[] = [];
  for (const occurrence of responseOccurrences(response)) {
    const access = outermost(occurrence).getParent();
    const holder = outermost(occurrence);
    if (access && Node.isPropertyAccessExpression(access) && access.getExpression() === holder && access.getName() === "data") {
      bodies.push({ kind: "expr", node: access });
      bodies.push(...returnedThroughThen(outermost(access)));
    }
  }
  return bodies;
}

function bodyOfJsonCall(json: CallExpression): Root[] {
  const outer = outermost(json);
  const parent = outer.getParent();
  if (parent && Node.isAwaitExpression(parent)) return [{ kind: "expr", node: parent }];
  return returnedThroughThen(outer);
}

// The places where the response object itself is used, following a `const res = await ...` alias.
function responseOccurrences(root: Root): Node[] {
  if (root.kind === "name") return Node.isIdentifier(root.node) ? referencesOf(root.node) : [];

  const outer = outermost(root.node);
  const parent = outer.getParent();
  if (parent && Node.isVariableDeclaration(parent) && parent.getInitializer() === outer && isConst(parent)) {
    const name = parent.getNameNode();
    return Node.isIdentifier(name) ? referencesOf(name) : [];
  }
  return [outer];
}

function patternOf(root: Root) {
  if (root.kind === "name") return Node.isObjectBindingPattern(root.node) ? root.node : undefined;

  const parent = outermost(root.node).getParent();
  if (parent && Node.isVariableDeclaration(parent) && isConst(parent)) {
    const name = parent.getNameNode();
    if (Node.isObjectBindingPattern(name)) return name;
  }
  return undefined;
}

function jsonCallOn(occurrence: Node): CallExpression | undefined {
  const holder = outermost(occurrence);
  const access = holder.getParent();
  if (!access || !Node.isPropertyAccessExpression(access) || access.getExpression() !== holder || access.getName() !== "json") {
    return undefined;
  }
  const call = access.getParent();
  return call && Node.isCallExpression(call) && call.getExpression() === access ? call : undefined;
}

// `.then((res) => res.json()).then((data) => ...)`: when the body is what a then-callback returns,
// the next then-callback receives it, and `await promise.then(...)` yields it.
function returnedThroughThen(returned: Node): Root[] {
  const callback = enclosingCallback(returned);
  const thenCall = callback ? thenCallOf(callback) : undefined;
  if (!thenCall) return [];

  const next = nextThen(thenCall);
  if (next) {
    const name = firstParameterName(next.getArguments()[0]);
    return name ? [{ kind: "name", node: name }] : [];
  }

  const parent = outermost(thenCall).getParent();
  return parent && Node.isAwaitExpression(parent) ? [{ kind: "expr", node: parent }] : [];
}

function enclosingCallback(returned: Node): Node | undefined {
  const parent = returned.getParent();
  if (parent && Node.isArrowFunction(parent) && parent.getBody() === returned) return parent;
  if (parent && Node.isReturnStatement(parent)) {
    return parent.getFirstAncestor((ancestor) => Node.isArrowFunction(ancestor) || Node.isFunctionExpression(ancestor));
  }
  return undefined;
}

function thenCallOf(callback: Node): CallExpression | undefined {
  const call = callback.getParent();
  if (call && Node.isCallExpression(call) && call.getArguments()[0] === callback) {
    const callee = call.getExpression();
    if (Node.isPropertyAccessExpression(callee) && callee.getName() === "then") return call;
  }
  return undefined;
}

function nextThen(thenCall: CallExpression): CallExpression | undefined {
  const outer = outermost(thenCall);
  const access = outer.getParent();
  if (access && Node.isPropertyAccessExpression(access) && access.getExpression() === outer && access.getName() === "then") {
    const next = access.getParent();
    if (next && Node.isCallExpression(next) && next.getExpression() === access) return next;
  }
  return undefined;
}

// ---- reading fields of the body ---------------------------------------------------------------

function collect(root: Root, prefix: string, reads: Set<string>, depth: number): void {
  if (depth > MAX_DEPTH) return;

  if (root.kind === "name" && Node.isObjectBindingPattern(root.node)) {
    for (const element of root.node.getElements()) {
      const key = keyOfElement(element);
      if (key) reads.add(prefix + key);
    }
    return;
  }

  const uses = root.kind === "expr" ? [root.node] : Node.isIdentifier(root.node) ? referencesOf(root.node) : [];
  for (const use of uses) consume(use, prefix, reads, depth);
}

// What happens to a value that is (or is a part of) the body: is it read, passed on, or reshaped?
function consume(use: Node, prefix: string, reads: Set<string>, depth: number): void {
  const node = outermost(use);
  const parent = node.getParent();
  if (!parent) return;

  // body.field, body.map(...)
  if (Node.isPropertyAccessExpression(parent) && parent.getExpression() === node) {
    const access = outermost(parent);
    const name = parent.getName();
    if (isWrite(access)) return;

    const call = callOn(access);
    if (call && (ITEM_CALLBACKS.has(name) || KEEPS_THE_LIST.has(name) || RETURNS_AN_ITEM.has(name))) {
      if (prefix === "") listMethod(call, name, reads, depth);
      return;
    }
    if (!BUILT_IN_MEMBERS.has(name)) reads.add(prefix + name);
    return;
  }

  // body["field"], list[0]
  if (Node.isElementAccessExpression(parent) && parent.getExpression() === node) {
    const access = outermost(parent);
    if (isWrite(access)) return;

    const index = parent.getArgumentExpression();
    if (index && (Node.isStringLiteral(index) || Node.isNoSubstitutionTemplateLiteral(index))) {
      reads.add(prefix + index.getLiteralText());
    } else if (prefix === "") {
      collect({ kind: "expr", node: access }, "[].", reads, depth + 1);
    }
    return;
  }

  // const copy = body;   const { a, b } = body;
  if (Node.isVariableDeclaration(parent) && parent.getInitializer() === node) {
    if (isConst(parent)) collect({ kind: "name", node: parent.getNameNode() }, prefix, reads, depth + 1);
    return;
  }

  // for (const item of list)
  if (Node.isForOfStatement(parent) && parent.getExpression() === node) {
    if (prefix !== "") return;
    const initializer = parent.getInitializer();
    if (Node.isVariableDeclarationList(initializer)) {
      const declaration = initializer.getDeclarations()[0];
      if (declaration) collect({ kind: "name", node: declaration.getNameNode() }, "[].", reads, depth + 1);
    }
    return;
  }

  // Anything else (an argument, a return value, a spread, JSX...) hands the body to code we do not follow.
}

// list.map((item) => ...), list.filter(...).map(...), list.find(...).name
function listMethod(call: CallExpression, name: string, reads: Set<string>, depth: number): void {
  const item = firstParameterName(call.getArguments()[0]);
  if (item) collect({ kind: "name", node: item }, "[].", reads, depth + 1);

  if (KEEPS_THE_LIST.has(name)) collect({ kind: "expr", node: call }, "", reads, depth + 1);
  if (RETURNS_AN_ITEM.has(name)) collect({ kind: "expr", node: call }, "[].", reads, depth + 1);
}

// ---- small helpers ----------------------------------------------------------------------------

// Climbs out of (x), x as T, x!, <T>x and x satisfies T: they do not change the value.
function outermost(node: Node): Node {
  let current = node;
  for (;;) {
    const parent = current.getParent();
    if (!parent) return current;

    const wrapper =
      Node.isParenthesizedExpression(parent) ||
      Node.isNonNullExpression(parent) ||
      Node.isAsExpression(parent) ||
      Node.isTypeAssertion(parent) ||
      Node.isSatisfiesExpression(parent);
    if (wrapper && parent.getExpression() === current) current = parent;
    else return current;
  }
}

// Assigning to a field, deleting it or incrementing it is not reading it.
function isWrite(access: Node): boolean {
  const parent = access.getParent();
  if (!parent) return false;

  if (Node.isBinaryExpression(parent) && parent.getLeft() === access) {
    const kind = parent.getOperatorToken().getKind();
    return kind >= SyntaxKind.FirstAssignment && kind <= SyntaxKind.LastAssignment;
  }
  if (Node.isPrefixUnaryExpression(parent) || Node.isPostfixUnaryExpression(parent)) {
    const operator = parent.getOperatorToken();
    return operator === SyntaxKind.PlusPlusToken || operator === SyntaxKind.MinusMinusToken;
  }
  return Node.isDeleteExpression(parent);
}

function callOn(access: Node): CallExpression | undefined {
  const parent = access.getParent();
  return parent && Node.isCallExpression(parent) && parent.getExpression() === access ? parent : undefined;
}

function firstParameterName(callback: Node | undefined): Node | undefined {
  if (callback && (Node.isArrowFunction(callback) || Node.isFunctionExpression(callback))) {
    return callback.getParameters()[0]?.getNameNode();
  }
  return undefined;
}

function referencesOf(name: Node): Node[] {
  return Node.isIdentifier(name) ? name.findReferencesAsNodes() : [];
}

// Only a const always holds what it was given.
function isConst(declaration: VariableDeclaration): boolean {
  const list = declaration.getParent();
  return Node.isVariableDeclarationList(list) && list.getDeclarationKind() === VariableDeclarationKind.Const;
}

// { a } and { a: b } both read the field "a". A rest element or a computed key reads nothing we can name.
function keyOfElement(element: BindingElement): string | null {
  if (element.getDotDotDotToken()) return null;

  const property = element.getPropertyNameNode();
  if (property) return Node.isComputedPropertyName(property) ? null : property.getText().replace(/^["']|["']$/g, "");

  const name = element.getNameNode();
  return Node.isIdentifier(name) ? name.getText() : null;
}