---
title: "Primate 0.46: XXX, YYY and ZZZ"
epoch: 1794513497
author: terrablue
---

Primate 0.46 is in development. The sections below are placeholders, not
release announcements. Replace them with verified highlights as work merges.

!!!
If you're new to Primate, we recommend reading the [quickstart] page to get
started.
!!!

## XXX

### Email validation hardening

Pema's `p.string.email()` rejects hostile long dot sequences without quadratic
regular-expression backtracking. The accepted email formats are unchanged;
no application migration is required.

Placeholder for the first verified highlight.

## YYY

### Same-origin redirect hardening

Same-origin redirects normalize leading slashes after resolving dot segments.
Both ordinary and enhanced navigation preserve the origin restriction, even
for relative redirects from request paths beginning with repeated slashes.
Explicit `allowExternal` behavior is unchanged.

Placeholder for the second verified highlight.

## ZZZ

### HEAD stream cleanup

HEAD responses cancel discarded GET response streams, including SSE setup
and native responses passed to `response.abort()`. Stream cleanup can release
timers and subscriptions rather than leaking resources on repeated HEAD
requests. Status and headers are preserved; cancellation is not awaited.

Placeholder for the third verified highlight.

## Buffered request body limits

The body limits shipped in [Primate 0.45.1] are also present in 0.46: **1 MiB**
for JSON/form/text and **16 MiB total** for multipart/blob by default, with
HTTP 413 on overflow. When upgrading from a version before 0.45.1, explicitly
raise `http.body.limit`, `http.body.uploadLimit` or a handler's `limit` if your
application accepts larger requests. These are buffered-reader limits, not a
streaming upload API. Direct `request.original` reads bypass them.

## Type export migration

Import `NavigationOptions` (formerly `NavigateOptions`) from
`primate/navigate`, and `ResponseDeferred` (formerly `Deferred`) from
`primate/response`. Import `ServeApp` from `primate/serve`, not
`primate/response`. Frontend integration authors can import `ViewResponse`
from `@primate/core/client`; it is no longer re-exported from
`primate/response`. `AppFacade` remains the configured application type
exported by `primate/app`. Direct Core consumers should make the corresponding
`NavigationOptions` change in `@primate/core/navigate` and
`@primate/core/client`, and use `ResponseDeferred` in
`@primate/core/response`.

## Database and localization types

Import the database adapter type `DB` from `primate/db` and the localization
configuration type `I18NConfig` from `primate/i18n`. Both are type-only exports.

## Website navigation

Documentation and API reference sidebars now keep their scroll position when
you follow links within the site or use the browser's back and forward buttons.
The mobile navigation drawer still closes after selecting a page.

The API sidebar now has a **Changelogs** category with separate histories for
[Primate](/api/changelog), [Core](/api/changelog/core), and
[Pema](/api/changelog/pema), rendered from each package's maintained changelog.
The existing Primate changelog URL is unchanged, and all three pages also have
`.md` source URLs.

[quickstart]: /docs/quickstart
[Primate 0.45.1]: /blog/primate-0451
