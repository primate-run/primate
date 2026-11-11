---
title: App routing
---

# Routing
Routing in Primate maps incoming HTTP requests to backend logic. Primate uses
**filesystem-based routing**: it breaks down the request **path** and maps it
to a file in `routes`.

For member signatures and validation contracts, see the [`primate/route` API]
reference.

[`primate/route` API]: /api/route

## Filesystem-based routing
In filesystem-based routing, files map directly to URL paths.
- `/` matches `routes/index.ts`
- `/user` matches `routes/user.ts`
- `/user/profile` matches `routes/user/profile.ts`

Route files may contain **path parameters** denoted with brackets. Resolved
parameters are available to [route handlers](#route-handlers) as `request.path`.

| Request path       | Route file              | `*` matches            |
|--------------------|-------------------------|------------------------|
| `/`                | [index.ts]              |                        |
| `/user`            | [user.ts]               |                        |
| `/user/*`          | [user/\[id\].ts]        | anything except `/`    |
| `/user/*`          | [user/\[...id\].ts]     | anything including `/` |
| `/user`, `/user/*` | [user/\[\[id\]\].ts]    | anything except `/`    |
| `/user`, `/user/*` | [user/\[\[...id\]\].ts] | anything including `/` |

[index.ts]: #static-routes
[user.ts]: #static-routes
[user/\[id\].ts]: #dynamic-routes
[user/\[...id\].ts]: #rest-routes
[user/\[\[id\]\].ts]: #optional-routes
[user/\[\[...id\]\].ts]: #optional-rest-routes

!!!
Path parameters are URL-decoded. Greedy segments (`[...name]`) match across `/`
and must be the **final** segment of a route path.
!!!

### Path schemas

Use `route.with({ path })` to validate and type all path parameters before the
handler runs.

```ts
// routes/user/[id].ts
import p from "pema";
import route from "primate/route";

const Path = p({
  id: p.string,
});

export default route({
  get: route.with({ path: Path }, request => {
    return request.path.get("id");
  }),
});
```

See [Pema objects] for ordinary, closed, partial and async object schemas.

Primate checks that the schema properties match the dynamic route segments. A
route at `routes/user/[id].ts` must declare an `id` property, and must not
declare unrelated path keys.

For async normalization, use `p.async(...)` with `.derive(...)`.

```ts
// routes/user/[id].ts
import p from "pema";
import route from "primate/route";

const Path = p.async({
  id: p.string,
}).derive(async ({ id }) => ({
  id: await resolveUserId(id),
}));

export default route({
  get: route.with({ path: Path }, request => {
    return request.path.get("id");
  }),
});
```

## Path normalization
Primate cleans up URLs before matching to make them consistent (e.g.,
collapsing slashes, ignoring trailing ones).

| Request path | Normalized to | Why |
|------------------|---------------|-----|
| `/` | `/` | Root is special |
| `/user/` | `/user` | Ignores trailing slash |
| `/user//profile` | `/user/profile` | Collapses multiple slashes |
| `/docs/index` | `/docs` | Treats explicit 'index' as parent |

!!!
Normalization doesn't decode parameters — that happens during matching if a
dynamic route captures them.
!!!

## Route resolution
Primate matches the normalized path to files by traversing segments like a
folder tree, prioritizing exact matches for predictability.

- **Split into segments** — `/user/profile` becomes `["user", "profile"]`.
- **Match step by step**
   - **Static first** — Exact file or directory names (`user.ts`).
   - **Then dynamic** — `[param].ts` or `[[param]].ts` for one segment.
   - **Rest if last** — `[...param].ts` or `[[...param]].ts` for the remainder.
- **Optional fallback** — If no exact match at the end, try an optional param
   with an empty value.

This ensures static > required > optional. If nothing matches, it's a 404.

### Rules for clean setups
Primate checks for ambiguities at startup and errors out if found.
- **Lowercase URL identity** — Route filenames and directory names can use any
  case, but their URL paths are always lowercase: `Route.ts` maps to `/route`,
  `ExtendedRoute.kt` to `/extendedroute`, and
  `extended-route/Index.kt` to `/extended-route`. No hyphens are inserted or
  removed, so `/extendedroute` and `/extended-route` remain different paths.
  Static request segments match regardless of case; captured dynamic values
  and declared parameter names retain their original case.
- **No canonical duplicates** — `Route.ts` and `route.js`, or `Route.ts` and
  `route/index.ts`, cannot coexist even if they declare different HTTP methods.
  Build errors show the lowercase conflicting route and original source names;
  source filenames/import paths are never changed.
- **One of each dynamic kind per level** — A single-segment route (`[id]`)
  may sit beside one rest route (`[...rest]`), but two single-segment routes or
  two rest routes at the same level are ambiguous.
- **No overlaps** — Avoid `a.ts` + `a/index.ts`, or static + same-level
  optional (e.g., `user.ts` + `user/[[id]].ts`).
- **Endpoints only** — Optionals and rests can't have subfiles; they're leaves.

| Defined routes | Request | Resolved file | Notes |
|--------------------------------------------------|--------------------|--------------------------------------|-------|
| `routes/user.ts` | `/user` | `routes/user.ts` | Static wins |
| `routes/user/[id].ts` | `/user/42` | `routes/user/[id].ts` | Captures one |
| `routes/user/[...name].ts` | `/user/john/adams` | `routes/user/[...name].ts` | Captures rest |
| `routes/[[id]].ts` (no index.ts) | `/` | `routes/[[id]].ts` | Empty optional |
| `routes/docs.ts` | `/docs/index` | `routes/docs.ts` | Normalization |
| `routes/a/[id].ts` + `routes/a/[...rest].ts` | `/a/x` | `routes/a/[id].ts` | Single segment wins |
| `routes/a/[id].ts` + `routes/a/[...rest].ts` | `/a/x/y` | `routes/a/[...rest].ts` | Rest fallback |
| `routes/user.ts` + `routes/user/[[id]].ts` | — | ✗ | Static shadows optional |
| `routes/a.ts` + `routes/a/index.ts` | — | ✗ | Overlap |

## Virtual route groups

A directory wrapped in parentheses organizes routes without adding a URL
segment. For example:

```text
routes/
  (account)/
    +layout.ts
    projects.ts
    settings.ts
  [namespace]/
    (reserved)/
      +hook.ts
      projects.ts
```

`routes/(account)/projects.ts` matches `/projects`, while
`routes/[namespace]/(reserved)/projects.ts` matches `/:namespace/projects`.
Groups may appear anywhere in the route tree and may be nested. Group names
must contain only letters, numbers, `_`, or `-`.

Special files remain scoped by the filesystem hierarchy. In the example,
`(account)/+layout.ts` applies only to routes inside `(account)`, and the
`(reserved)/+hook.ts` hook does not apply to sibling namespace routes. Because
group directories are absent from URLs, Primate rejects collisions at startup
and reports every source path. Two files such as `(a)/projects.ts` and
`(b)/projects.ts` cannot both define `/projects`. The same applies to patterns
whose matches overlap through groups: `index.ts` conflicts with
`(a)/[[id]].ts`, and `[id].ts` conflicts with `(a)/[...rest].ts`.

For client-rendered route pages, a virtual group is also a lazy bundle seam.
The application and framework runtime stay in the partition's shared build
graph, while the group's collocated pages, layouts, CSS, and route-related
dependencies are emitted behind a group entrypoint. Direct responses preload
the active group. Client navigation loads its JavaScript and CSS before
disposing the active page; a failed load leaves the current URL, page, and
styles intact. Navigation inside an already loaded group continues with JSON
responses and does not download the group JavaScript again.

For nested groups, the deepest group containing a route owns its entrypoint;
ancestor layouts become dependencies and esbuild may place common code in
shared chunks. Traditional top-level `views/` remain in the application bundle
because route handlers can select them dynamically.

Virtual groups are performance and organization boundaries, **not**
authorization boundaries. Their files may be publicly addressable and share
chunks. Use [client partitions](/docs/configuration#client-partitions) when
assets require independently built output trees, and continue authorizing
every protected request on the server.

## Static routes
Static routes have the highest priority in route resolution.

| Request path | Route file     |
|--------------|----------------|
| `/`          | `index.ts`     |
| `/user`      | `user.ts`      |
| `/user/john` | `user/john.ts` |

!!!
You can also represent a route with an `index.ts` file inside a directory
(e.g., `routes/user/index.ts` for `/user`). This is equivalent to `user.ts` —
pick one style per route. Using directories with `index.ts` is handy for
grouping routes to add [special files](#special-files) like layouts or hooks.
!!!

## Dynamic routes
Dynamic routes use single brackets for a single segment. The parameter matches
any value **except** `/`.

`routes/user/[name].ts` matches:

| Request path       | Matches |
|--------------------|---------|
| `/user/2`          | ✓ `request.path.get("name")` is `"2"` |
| `/user/john`       | ✓ `request.path.get("name")` is `"john"` |
| `/user`            | ✗ parameter required |
| `/user/john/adams` | ✗ doesn't match `/` |

## Rest routes
Rest routes use single brackets with three dots. The parameter matches any
value **including** `/`.

`routes/user/[...name].ts` matches:

| Request path       | Matches |
|--------------------|---------|
| `/user/2`          | ✓ `request.path.get("name")` is `"2"` |
| `/user/john`       | ✓ `request.path.get("name")` is `"john"` |
| `/user`            | ✗ parameter required |
| `/user/john/adams` | ✓ `request.path.get("name")` is `"john/adams"` |

!!!
Because they match across `/`, **rest segments must be the final segment** of a
route path.
!!!

## Optional routes
Optional routes use **double brackets**. The parameter matches any value
**except** `/` and **can be empty** (i.e., absent).

`routes/user/[[name]].ts` matches:

| Request path       | Matches |
|--------------------|---------|
| `/user/2`          | ✓ `request.path.try("name")` is `"2"` |
| `/user/john`       | ✓ `request.path.try("name")` is `"john"` |
| `/user`            | ✓ `request.path.try("name")` is `undefined` |
| `/user/john/adams` | ✗ doesn't match `/` |

Optional parameters may only appear at the **end** of a route path.

!!!
For optional segments, prefer `.try("key")` (or a schema default).
`.get("key")` throws when the parameter is absent.
!!!

## Optional rest routes
Optional rest routes use **double brackets with three dots**. The parameter
matches any value **including** `/` and **can be empty**.

`routes/user/[[...name]].ts` matches:

| Request path       | Matches |
|--------------------|---------|
| `/user/2`          | ✓ `request.path.try("name")` is `"2"` |
| `/user/john`       | ✓ `request.path.try("name")` is `"john"` |
| `/user`            | ✓ `request.path.try("name")` is `undefined` |
| `/user/john/adams` | ✓ `request.path.try("name")` is `"john/adams"` |

## Route handlers
Route files may contain one or more route handlers that match the request's
HTTP verb. Handlers map requests to responses.

[s=routing/route-handlers]

## Special files

Files whose names start with `+` are **special**: they do **not** map to HTTP
paths. Instead, they influence how routes in their directory (and below) behave.

| Special file              | Purpose                              | Recursive |
|---------------------------|--------------------------------------|-----------|
| [+layout.ts](#layouts)    | Wrap route output in a layout        | ✓         |
| [+hook.ts](#hooks)        | Intercept and transform requests     | ✓         |
| [+error.ts](#error-files) | Handle errors thrown by routes       | ✗         |

!!!
*Recursive* means the file affects the current directory **and all
subdirectories**. Special files don't map to paths and don't stack arbitrarily
— see each section for composition and precedence.
!!!

### Layouts
Layouts live in `+layout.ts` and **compose** from the route's directory upward.
The route's content is rendered into the **nearest** layout (same directory,
if present), which is then rendered into the next parent layout, and so on up
to `routes/`.

[s=routing/layouts/layout]

The rendered layout component must render the route content via a slot/children,
depending on your frontend.

[s=routing/layouts/frontend]

Layouts may also render a collocated frontend component with `response.page`.
For example, `routes/+layout.ts` can render `routes/+layout.tsx`,
`routes/+layout.svelte`, `routes/+layout.vue`, or any other configured frontend
extension.

A layout handler for the request method takes precedence. If it is not defined,
Primate falls back to the layout's `get` handler, so the usual GET-only layout
also frames views returned from POST and other methods.

Layout handlers run only when the route returns a frontend view that consumes
them. They are not run for JSON, redirects, images, feeds, or other plain
responses.

!!!
**Composition order**: the innermost layout (closest to the route) renders
first; each parent layout wraps it.
!!!

### Hooks
Hooks live in `+hook.ts`. A hook intercepts **all routes in its directory and
below**. Hooks execute **top-down**: the highest parent hook runs first; it
calls `next(request)` to pass control to the next hook; finally the route runs.

```ts
// routes/admin/+hook.ts
import route from "primate/route";

export default route.hook((request, next) => {
  if (request.query.try("password") === "opensesame") {
    return next(request);
  }
  return "wrong";
});
```

* Return `next(request)` to **continue** to the next hook or route handler.
* Return any other response to **short-circuit** (e.g., redirect, error page).
* You **must** return something — returning `undefined` is an error.

### Request context

Hooks often compute values that downstream hooks and route handlers need (auth
user, locale, feature flags, request IDs, etc.). Use **request context** to
attach those derived values to the request as it flows through the hook chain.

Set context in a hook with `request.context.set()`:

```ts
// routes/+hook.ts
import route from "primate/route";

export default route.hook((request, next) => {
  request.context.set("user", { id: 1, name: "John" });
  return next(request);
});
```

Read it in nested hooks or route handlers with `request.context.get()` or
`request.context.try()`:

```ts
// routes/dashboard/index.ts
import route from "primate/route";

export default route({
  get(request) {
      const user = request.context.get<{ id: number; name: string }>("user");
      return { greeting: `Hello, ${user.name}` };
  },
});
```

!!!
`RequestFacade` context is **mutable**. `request.context.set(...)` updates the
current request's context for downstream hooks and the route handler.
!!!

For the full API and semantics, see
[Handling requests → Request context](/docs/requests#request-context).

!!!
**Execution order**: parent hooks run before child hooks. The route runs only
after all applicable hooks have called `next(request)`.
!!!

### Error files
Error files live in `+error.ts`. An error handler applies to its directory
**and all subdirectories**, but handlers do **not** compose: when an error is
thrown, the **nearest** `+error.ts` up the directory tree handles it. Only one
error handler runs.

An error handler for the request method takes precedence. If it is not defined,
Primate falls back to the error file's `get` handler.

This also includes failures in application request hooks that run before route
dispatch, such as session or database lookup failures, when the request matches
a route. The matched route's nearest error file is used. Error handlers apply
to API routes as well as browser routes; branch on the request path or headers
when APIs should retain a plain or JSON error response.

[s=routing/errors]

!!!
**Precedence**: the closest `+error.ts` (same directory, then parent, etc.)
takes precedence. Unlike layouts and hooks, error handlers aren't layered.
!!!

[Pema objects]: /docs/pema/objects
