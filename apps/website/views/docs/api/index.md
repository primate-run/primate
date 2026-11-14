---
title: API Reference
---

# API Reference

Start with the application and its modules, then follow a request through
routes, runtime services and data. Browser APIs and testing follow.

- [App](/api/app) — Define application configuration and use its returned
  runtime facade.
- [Module](/api/module) — Create modules and register lifecycle hooks.
- [Route](/api/route) — Define route handlers, validation, hooks, and typed
  browser endpoint clients.
- [Request](/api/request) — Read request data, forward requests, and use
  request-scoped context.
- [Response](/api/response) — Create page, JSON, text, redirect, and streaming
  responses.
- [Session](/api/session) — Configure and access persisted application
  sessions.
- [I18N](/api/i18n) — Configure locales and translate messages on the server
  and client.
- [Store](/api/store) — Define database-backed records, relations, and queries.
- [Database](/api/db) — Type a database adapter shared by stores and migrations.
- [Navigate](/api/navigate) — Perform browser navigation and inspect its
  results.
- [Events](/api/events) — Subscribe to browser lifecycle and navigation events.
- [Test Application](/api/test) — Build an application test harness and make
  in-process requests.

## Changelogs

Read each package's own release history, using its npm package versions:

- [Primate](/api/changelog) — `primate`.
- [Core](/api/changelog/core) — `@primate/core`.
- [Pema](/api/changelog/pema) — `pema`.

Append `.md` to a changelog URL to read its Markdown source.
