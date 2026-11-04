---
title: Primate 0.45
epoch: 0
author: terrablue
---

## Test requests without a network server

Primate now provides an in-process request harness for application tests. It
builds and initializes the real application, then constructs requests from a
URL and optional `RequestInit` before using the same request-to-response
pipeline as the HTTP server:

```ts
import test from "primate/test";

await using app = await test(import.meta.dirname);
const response = await app.request("https://example.test/api/items");
```

The harness covers routing, hooks, request data and schemas, static assets,
response conversion and error handling without binding a network port. Startup
hooks still run and may have external side effects, so tests should use normal
application configuration for test dependencies and dispose each harness.

Use a served application or browser fixture when testing transport behavior,
including WebSockets, TLS, timeouts, connection handling and backpressure. See
[Testing] for the complete lifecycle and isolation contract, or use the
[`primate/test` API reference] for exact factory and `TestApp` signatures.

[Testing]: /docs/testing
[`primate/test` API reference]: /api/test

## Explicit SQL Store transactions

PostgreSQL, MySQL/MariaDB, OracleDB, and SQLite Stores can now share an explicit
transaction without changing imported Store modules:

```ts
await using tx = await db.transaction();

const account = await Account.lock(id);

if (account.balance < amount) {
  throw new Error("Insufficient funds");
}

await Transfer.insert({ accountId: id, amount });
await Account.update(id, {
  set: { balance: account.balance - amount },
});

await tx.commit();
```

Only `db.transaction()` opens a transaction; Primate does not start one
automatically for requests or Store calls. Leaving an uncommitted `await using`
scope waits for rollback, while successful commits remain committed and
disposal ends only the scope. Nested transactions on the same database are
rejected, and stale asynchronous descendants fail instead of escaping into
ordinary database work.

PostgreSQL, MySQL/MariaDB, and OracleDB provide held row locks with their native
lock strengths. SQLite uses a database-wide `BEGIN IMMEDIATE` fence, so its
`Store.lock()` returns the requested row under that fence rather than claiming
a row-level lock. MemoryDB,
JSONDB, and MongoDB reject this public scoped API. See the updated
[Store transaction reference] for signatures, lifecycle, errors, and backend
details.

[Store transaction reference]: /api/store#scoped-sql-transactions

## API reference

The new [API overview] links the public references in one place. A dedicated
[Store API reference] and [`primate/route`] reference cover signatures, query
options, CRUD behavior, route handlers, validation options, browser endpoint
clients, hooks, and examples. The [`primate/request` reference] inventories the
route request facade, body readers, normalized value bags, forwarding, and
request-scoped context. [Configuration], [module lifecycle], and
[application facade] references cover the remaining framework setup contracts
and correct the application guide's obsolete `app.view()` examples to use
`app.views.get()`. The [`primate/response` reference] documents every shipped
response helper, overload, option, exported type, and server/browser boundary.
The [`primate/session` reference] covers factory inference, cookie defaults,
custom-store constraints, request-scoped operations, and errors.
The [`primate/i18n` reference] covers catalog declaration, configuration,
typed translation, persistence, and the distinct server/browser operations.
The [`primate/navigate` reference] documents programmatic navigation, refresh,
entry state, completion events, and browser-only behavior. The
[`primate/events` reference] covers typed keyed channels and their in-memory
runtime scope.
Builds now reject `route.hook()` exports outside `+hook` files instead of
silently omitting them from the route registry.
Application-facing route exports now contain only supported operations;
generated browser clients and server route registration use private framework
wiring without changing typed HTTP methods or route behavior.
The API area also renders the package-owned [`primate` changelog], starting
with the verified 0.44.0 package release history.

[API overview]: /api
[Store API reference]: /api/store
[`primate/route`]: /api/route
[`primate/request` reference]: /api/request
[Configuration]: /api/config
[module lifecycle]: /api/module
[application facade]: /api/app-facade
[`primate/response` reference]: /api/response
[`primate/session` reference]: /api/session
[`primate/i18n` reference]: /api/i18n
[`primate/navigate` reference]: /api/navigate
[`primate/events` reference]: /api/events
[`primate` changelog]: /api/changelog

## A clearer place to learn Primate

The website now has a refreshed design across the homepage, documentation,
guides and blog. More readable code examples, clearer navigation and a more
consistent light and dark appearance make it easier to find your way around.
On documentation pages, the sidebar now stops before the footer.
