# @primate/core changelog

## 0.14.0-pre (unreleased)

### Reject misplaced route hooks

Production builds now reject a function created by `route.hook()` when it is
exported from an ordinary route file. Route hooks must be exported from
`+hook.js`, `+hook.ts`, or another supported backend extension using the
`+hook` basename. Previously, a misplaced hook was silently omitted from the
route registry.
