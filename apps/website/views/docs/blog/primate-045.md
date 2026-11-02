---
title: Primate 0.45
epoch: 0
author: terrablue
---

## Test requests without a network server

Primate now provides an in-process request harness for application tests. It
builds and initializes the real application, then sends standard `Request`
objects through the same request-to-response pipeline used by the HTTP server:

```ts
import test from "primate/test";

await using app = await test(import.meta.dirname);
const response = await app.request(
  new Request("https://example.test/api/items"),
);
```

The harness covers routing, hooks, request data and schemas, static assets,
response conversion and error handling without binding a network port. Startup
hooks still run and may have external side effects, so tests should use normal
application configuration for test dependencies and dispose each harness.

Use a served application or browser fixture when testing transport behavior,
including WebSockets, TLS, timeouts, connection handling and backpressure. See
[Testing] for the complete lifecycle and isolation contract.

[Testing]: /docs/testing
