# Limitations

rift would rather stay quiet than guess, so most of the list below is things it does not report. Each item was checked against the current code, not written from memory.

## What the extractor reads

- **`fetch`** (also `window.fetch`, `globalThis.fetch`, `self.fetch`) **and `axios`**: `axios.get/post/put/patch/delete/head/options(...)`, `axios({ ... })`, `.request({ ... })`, and instances made with `axios.create({ baseURL })`, including instances imported from another file. A `baseURL` is joined to the URL the way axios does it, unless the URL is absolute.
- **Nothing else.** `XMLHttpRequest`, other HTTP clients (`ky`, `ofetch`, Angular's `HttpClient`) and your own wrappers such as `api.get("/x")` that do not come from `axios.create` are not detected at all: those calls simply do not show up in the report. An axios instance kept in an object property (`this.http = axios.create(...)`) is not detected either, and neither is a `baseURL` set with `axios.defaults.baseURL` or rewritten by an interceptor: rift only reads the call site. `fetch(new URL(...))` and `fetch(new Request(...))` are detected but reported as unread.
- **Absolute URLs are not checked.** A URL such as `https://api.github.com/users` points to another server, so it cannot be compared with the backend's paths and is reported as unread.
- **Only `.ts` and `.tsx` files.** `.js`, `.jsx`, `.vue` and `.svelte` are not scanned.

## What it can work out about a URL

rift rebuilds a URL from string literals, template literals, `+` concatenation, local `const` variables (also when imported from another file), `this.method()` and function calls that have a single `return`, and `let` variables that are only ever extended with a query string. Query strings are dropped, and `encodeURIComponent(x)`, `String(x)` and `value || "0"` count as one path segment.

A call is reported as **unread** (not checked, and counted in the coverage line) when:

- the URL, or its first part, comes from a function parameter, so the path is built by whoever calls the function (3 of the 71 calls in Focalboard);
- it starts with something rift cannot follow, such as a property of a config object;
- it is built with a `let` that is reassigned or receives path text;
- it goes through a function that has more than one `return`, or an arrow function stored in a variable.

## The HTTP method

The method is read only from a plain `method: "POST"` (no `method` means GET). If the options object has a spread, a `{ method }` shorthand, a variable, or is built elsewhere, the method may be hidden, so the call is reported as unread with method `UNKNOWN`. rift does not assume GET.

## How paths are compared

- Parameter names never matter: `{boardId}` and `{boardID}` are the same.
- **A backend `{param}` accepts any value.** If the spec has `/categories/{categoryID}` and the frontend calls `/categories/reorder`, rift sees a match. In Focalboard this hides one undocumented endpoint (`PUT /teams/{id}/categories/reorder`). rift cannot know `reorder` is a route of its own.
- A frontend parameter against fixed text on the backend (`/boards/{id}` vs `/boards/search`) is a **loose** match: accepted only when nothing matches better, so it never hides an unused endpoint that has a proper match.
- A path segment that only contains a parameter (such as `{name}.json`) is treated as a whole parameter.
- Constraints in the spec, such as a regular expression on a path parameter, are ignored. Only the first `servers` entry's path (or the Swagger 2.0 `basePath`) is used as the base path.
- Paths are case sensitive.

## What is compared

- **Endpoints, methods and the fields of success responses.** A field is checked only when the spec describes the response (an object with `properties`, or a list of them) and the frontend reads it in the same function as the call. Objects without properties or with `additionalProperties`, text and empty responses are not judged. For `allOf`, `anyOf` and `oneOf`, a field counts as declared when any part declares it.
- **Only the first level of a response.** `data.owner.name` is checked as `owner`; nested fields are not compared, and types never are.
- **Fields are followed through returns, not through arguments.** If a function returns the body or the response (and has a single `return`), the code that calls it is followed, up to 25 callers. If the body is passed to a function as an argument (`parse(response)`), or the function has several returns, rift stops there: it can miss a field, but it does not invent one. Only `const` variables are followed, and a field the code assigns itself (`body.selected = true`) does not count.
- A list read as an object, or an object read as a list, is left alone.
- Request bodies and query parameters are not compared.
- **Orphans only speak about the scanned frontend.** A mobile app, a script or a test may call an endpoint the web frontend does not. Their confidence is the share of frontend calls rift could read.
- rift trusts the spec. A spec that is out of date is exactly the kind of thing it reports, but it cannot tell which side is wrong: that takes a person reading both.

## Everything else

- Needs Java 21+ and Node 22+. Specs must be Swagger 2.0 or OpenAPI 3.
- Speed was measured only on the Focalboard webapp (about 5 seconds on Linux). Larger codebases are untested.
- The GitHub Action downloads the released files when you pin a version (`@v0.1.0`). Using `@main` builds rift from source on every run (1 to 2 minutes).
- Annotations appear inline in the pull request diff only when the reported line is part of the diff. Otherwise they show in the Checks tab.