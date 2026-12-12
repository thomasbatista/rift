# Architecture

```mermaid
flowchart LR
  FE["Frontend code (.ts / .tsx)"] --> EX["rift-extractor-ts: Node + ts-morph"]
  EX --> G[("consumption-graph.json")]
  SPEC["Backend spec: Swagger 2.0 / OpenAPI 3"] --> OL["OpenApiLoader: swagger-parser"]
  G --> GL["ConsumptionGraphLoader: Jackson"]
  OL --> DE["DiffEngine + PathMatcher"]
  GL --> DE
  DE --> RP["Reporters: text, json, github"]
  RP --> OUT["Terminal, CI annotations, exit code"]
```

## Why two languages

Reading TypeScript properly needs the TypeScript compiler. `ts-morph` wraps it and exposes the syntax tree and the type checker, which is how rift follows an identifier to its declaration, including across files. Nothing comparable exists for Java.

The comparison itself has no reason to know anything about TypeScript. So the TypeScript part (the **extractor**) does one job: read frontend code and write `consumption-graph.json`. The Java part (the **core**) reads that file and the spec and does everything else.

The only thing they share is the file format, described in [docs/consumption-graph.md](docs/consumption-graph.md). An extractor for another language (Kotlin, Swift, Dart) only has to write the same JSON, and the core does not change.

## The extractor

For every `fetch(...)` call it works out two things, the method and the URL, and for each one it either knows the answer or says it does not.

A URL is rebuilt as a list of **parts**: fixed text, and parameters it could not resolve. A string literal is one text part. A template literal or a `+` joins the parts of each side. A local `const` is replaced by its initializer, and a call to a method with a single `return` by the returned expression. Whatever cannot be followed becomes a parameter part, and that becomes `{name}` in the final path.

Two rules decide how much to trust the result:

- **A URL must start with fixed text.** One that starts with an unknown part could be any path at all, so it is `dynamic` and the core ignores it.
- **Confidence** goes down as knowledge goes down: 1.0 for a plain string, 0.9 for a URL rebuilt from known text, 0.8 when the unknown parts are plain names, 0.5 when one is an expression.

A `let` is followed only if it never changes the path; one that is reassigned has several possible values, and rift refuses to pick.

## The core

1. `OpenApiLoader` reads the spec with `swagger-parser` (Swagger 2.0 and OpenAPI 3 become the same model) and lists `METHOD /full/path`, adding the base path.
2. `ConsumptionGraphLoader` reads the extractor's file and rejects versions it does not know.
3. `DiffEngine` takes each resolved call, keeps the endpoints with the same method, and asks `PathMatcher` for the best match. No match gives `MISSING_ENDPOINT`. Every endpoint that no call reached gives `ORPHAN_ENDPOINT`.
4. A reporter prints the result and the CLI picks the exit code.

`PathMatcher` compares paths segment by segment and returns a **strict** or **loose** match. Strict beats loose, and more identical fixed segments beat fewer. That keeps a call to `/boards/{id}` from being credited to `/boards/search`.

Confidence travels with every finding. A missing endpoint carries the confidence of the call that produced it. An orphan carries the share of frontend calls that were understood, because the less of the frontend was read, the likelier an unused endpoint is used by a call that was not.

## Response fields

Besides endpoints, rift compares the fields of responses.

**In the extractor**, `fields.ts` follows the parsed body from the call (`await res.json()`, `.then((r) => r.json())`, axios's `response.data` or `{ data }`) to the places where it is read: `body.name`, `body["name"]`, `const { name } = body`, and, for a list, `list.map((item) => item.name)`, `for (const item of list)` or `list[0].name`. The result is `fieldsRead` on the call: `name` for a field of the body and `[].name` for a field of the items of a list. Only a `const` is followed, a write (`body.x = 1`) is not a read, when a function with a single return returns the body or the response, the extractor follows its callers, and when the body is handed to a function as an argument it stops: it can miss fields but never invents one.

**In the core**, `OpenApiLoader` reads the first success response of each operation into a `ResponseShape`: the fields it declares, written the same way, or `UNKNOWN` when the spec says too little (no properties, `additionalProperties`, text, no body). `DiffEngine` compares them only when the call matches exactly one endpoint strictly and the shape is known. A field that is read but not declared is a `MISSING_FIELD`, with the closest declared name as a suggestion (edit distance and containment, so `owner` suggests `ownerName`).

## Decisions worth knowing

- **Precision over coverage.** A false alarm costs more trust than a missed finding, so uncertain calls are skipped and counted in the coverage line instead of reported.
- **Silence by default.** Findings below `--min-confidence` are hidden, and the report always says how many.
- **Only what breaks the frontend fails the build.** A missing endpoint or a missing field fails it. An orphan is a cleanup candidate, so it does not, unless you ask with `--fail-on all`.
- **Exit codes are part of the interface.** `1` means findings, `2` means rift could not run, so a broken setup never looks like a clean pass.