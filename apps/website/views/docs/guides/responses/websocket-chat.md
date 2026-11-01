---
title: Implement a real-time chat with `WebSocket`
---

You can use the `ws` handler to upgrade a `GET` route to `WebSocket`. To use
this to implement a real-time chat application, first create a Marko client.

!!!
This assumes you have [installed and loaded](/guides/load-modules)
`@primate/marko` in your config file.
!!!

---

Marko bundles the component's styles and browser script with the application.

[s=guides/responses/websocket-chat/component]

---

Serve the client from the index route (`/`).

[s=guides/responses/websocket-chat/index]

---

At the `/ws` route, upgrade with the `ws` handler, maintaining a list of active
web socket connections and distributing messages to all active chat
participants. The message counter belongs to the sending connection and is
incremented once before broadcasting; messages beyond its limit are ignored.
The optional `limit` query parameter defaults to 20.

[s=guides/responses/websocket-chat/ws]
