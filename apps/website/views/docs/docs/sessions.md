---
title: Sessions
---

# Sessions

Sessions let you persist state across requests: authentication, user
preferences, shopping carts, or any other server-side data you want tied to a
client. Primate manages session cookies, validates session data, and ensures
changes are committed only if your route succeeds.

For exact factory overloads, cookie defaults, constraints, and facade methods,
see the [`primate/session` API reference](/api/session).

## Configuration

Sessions are configured in `config/session.ts`. By default Primate uses an
in-memory store that accepts JSON-compatible object data, but you may also use
any store defined in `stores` or define one directly in `config/session.ts`.

### Session options

|Option|Default|Description|
|-|-|-|
|[cookie.httpOnly](#cookie-httponly)|`true`|mark cookie as `HttpOnly`|
|[cookie.maxAge](#cookie-maxage)|none|persist cookie for this many seconds|
|[cookie.name](#cookie-name)|`"session_id"`|name of the session cookie|
|[cookie.path](#cookie-path)|`"/"`|path for which the cookie is valid|
|[cookie.sameSite](#cookie-samesite)|`"Lax"`|`SameSite` cookie policy|
|[cookie.secure](#cookie-secure)|app TLS setting|mark cookie as `Secure`|
|[store](#store)|default in-memory store|store managing sessions|

### `cookie.httpOnly`

Whether the session cookie should be marked `HttpOnly` (hidden from client-side
JavaScript).

### `cookie.maxAge`

The number of seconds for which the browser should retain the session cookie.
When omitted, the cookie is a browser session cookie and is removed when the
browser session ends. Set a non-negative integer to emit `Max-Age` and create
a persistent cookie:

```ts
export default session({
  cookie: {
    maxAge: 60 * 60 * 24 * 30,
  },
  store: Session,
});
```

This controls the browser cookie lifetime; ensure the session records in your
store have an appropriate retention policy as well.

### `cookie.name`

The name of the session cookie.

### `cookie.path`

The path for which the cookie is valid.

### `cookie.sameSite`

The `SameSite` cookie policy: `"Strict"`, `"Lax"`, or `"None"`.

### `cookie.secure`

Whether the session cookie should be marked `Secure`. By default, this follows
Primate's TLS configuration. Set it explicitly when TLS terminates at a reverse
proxy and Primate receives plain HTTP from that trusted proxy:

```ts
export default session({
  cookie: {
    secure: true,
  },
  store: Session,
});
```

The same setting is used when clearing a destroyed session cookie.

### `store`

The session store. By default Primate uses a store managed in memory, but you
can use any store defined in `stores` or define one directly in
`config/session.ts`. The store will be used for both validating the data and
persisting it to a database of your choice.

The default store accepts JSON-compatible objects and resets whenever the app
restarts. This makes it useful while developing an application. You can later
switch to a custom store without changing route code; declare every session
field in the custom store schema before switching.

The store must include a `session_id` field of type UUID. Primate uses this to
associate each stored record with the session cookie.




### Example

First create the store inside `stores`.

```ts
import db from "@/config/db";
import p from "pema";
import store from "primate/store";

export default store({
  table: "session",
  db,
  schema: {
    id: store.key.primary(p.u32),
    session_id: p.uuid,
    user_id: p.number,
    last_active: p.date,
    // additional fields as needed
  },
});
```

Then refer to it in your configuration file.

```ts
import session from "primate/session";
import Session from "@/stores/Session";

export default session({
  store: Session,
});
```

## Session facade

The session facade is the API used in routes to interact with session state.
It hides cookie handling and persistence details, exposing a simple interface
to create, read, update, and destroy sessions.

| method / property | description |
| ----------------- | ----------- |
| `id`              | request-local session ID; not a database lookup |
| `exists`          | whether the request-local ID is defined |
| `create(initial)` | start a session with initial data; generates a new ID |
| `get()`           | return current session data; throws if none |
| `try()`           | return data if a session exists, otherwise `undefined` |
| `set(data)`        | replace session data or derive from the previous state |
| `destroy()`       | end the session and clear the cookie |

### Usage in routes

Import the session facade via `@/config/session`. It is bound to the session store you
used in `config/session.ts`.

```ts
import session from "@/config/session";
import route from "primate/route";

export default route({
  async get() {
    if (await session.try() === undefined) {
      await session.create({ user_id: 42 });
    }

    const data = await session.get();
    return `User ${data.user_id} last active at ${data.last_active.toISOString()}`;
  },
});
```


## Validation

Primate validates data passed to `create` and `set` using the provided session
store.

```ts
import db from "@/config/db";
import p from "pema";
import store from "primate/store";

export default store({
  table: "session",
  db,
  schema: {
    id: store.key.primary(p.u32),
    session_id: p.uuid,
    token: p.string.min(10),
  },
});
```

```ts
import session from "@/config/session";
import route from "primate/route";

export default route({
  async post() {
      // throws if token is shorter than 10 characters
      await session.set({ token: "abc" });
  },
});
```

!!!
Reads validate stored data, while `destroy` does not take data to validate.
!!!

This ensures your session store never contains malformed data.
See [Pema and Stores] for persistent field compatibility and [Pema errors] for
the structured issues produced by failed parsing.

## Concurrent requests

Session reads and writes are awaited Store operations, not a snapshot saved
after the route returns. On the same database instance, they participate in
the active scoped transaction; rollback discards changes and the associated
cookie. Outside a transaction, each awaited write commits independently, even
if the route later fails. A committed database write cannot guarantee the
client receives the HTTP cookie: delivery is not part of the SQL transaction.

[Pema and Stores]: /docs/pema/stores
[Pema errors]: /docs/pema/errors
