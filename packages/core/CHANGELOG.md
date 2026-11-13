# @primate/core changelog

## Unreleased (0.45 maintenance)

- Bound buffered request bodies before decoding and validation: 1 MiB for
  JSON/form/text and 16 MiB total for multipart/blob by default. Overflow
  cancels reading and returns HTTP 413, including chunked requests without
  `Content-Length`. Configure `http.body.limit`, `http.body.uploadLimit`, or
  a handler's `route.with({ limit })` for larger requests. Direct reads through
  `request.original` are not covered. This is not a streaming upload API.
- Prevent dot-segment normalization from turning same-origin redirects into
  protocol-relative external targets in `Location` or `Primate-Redirect`.
  Explicit `allowExternal` behavior is unchanged.
- Cancel discarded response bodies on HEAD requests, including GET fallback
  streams and native responses passed to `response.abort()`, so stream-owned
  cleanup can release timers and subscriptions. Response status and headers
  are preserved; cancellation does not delay the HEAD response.

## 0.14.0 (2026-11-12)

- Added scoped SQL Store transactions with explicit commit/rollback and held
  locks for PostgreSQL, MySQL, Oracle, and SQLite. SQLite uses a database-wide
  write fence rather than row-level locks; other Store drivers do not support
  the transaction API.
- Session operations now await Store-backed reads and writes, including inside
  active transactions. Request context follows asynchronous handlers and
  coroutine/Promise continuations.
- Added lowercased route identity and collision detection across backends,
  explicit page responses for non-JS backends, and live SSE/WebSocket response
  handling at the Core boundary.
- Removed automatic Store `.sequence()` fields. Preserve durable high-water
  sequence values before switching to application-managed numbering.
- Added the in-process application test boundary, native iOS build support,
  and stricter route-hook and native-add-on validation.
- Direct `@primate/core/db` consumers must import `sql_placeholders` and
  `replace_sql_parameters` from its default aggregate; the runtime `Code` value
  on `@primate/core/db/errors` is now `errors.Code` on its default aggregate.
  The named `Code` type remains available.

### Keep generated route integration private

Generated browser route clients now use a private build-time module, while the
private serving runtime owns server route registration. The public route
factory no longer exposes the generated-only `connect` operation, and the
Router singleton is no longer available through public package entrypoints.
Typed browser HTTP methods and server route registration continue to work
without application changes.

### Reject misplaced route hooks

Production builds now reject a function created by `route.hook()` when it is
exported from an ordinary route file. Route hooks must be exported from
`+hook.js`, `+hook.ts`, or another supported backend extension using the
`+hook` basename. Previously, a misplaced hook was silently omitted from the
route registry.
