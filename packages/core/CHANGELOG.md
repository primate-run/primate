# @primate/core changelog

## 0.14.0-pre (unreleased)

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
