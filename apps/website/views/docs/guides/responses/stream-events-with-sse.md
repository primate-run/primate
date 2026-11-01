---
title: Stream events with SSE
---

Use **Server-Sent Events (SSE)** to push updates to the browser over a
long-lived HTTP response (`text/event-stream`). The `sse` helper handles headers
and the connection lifecycle.

!!!
This assumes you have [installed and loaded](/guides/load-modules)
`@primate/marko` in your config file.
!!!

---

### 1) Client — subscribe to events

Create a Marko component that subscribes to SSE via `EventSource`.

[s=guides/responses/stream-events-with-sse/component]

---

### 2) Serve a page (route choice is flexible)

You can serve this page from **any** route. We'll use `/` for brevity.

[s=guides/responses/stream-events-with-sse/index]

---

### 3) Server — SSE endpoint

Expose `/sse` and periodically send events.

[s=guides/responses/stream-events-with-sse/sse]

The function passed to `response.sse` runs when the stream starts. Return a
cleanup function to clear timers or unsubscribe from event channels when the
client disconnects. Call `source.close()` when the server needs to end the
stream; the same cleanup function runs exactly once in either case.

Event names must be non-empty single-line strings without control characters.
For an unnamed default `message` event, call `source.send(data)` with one string
argument.

For keyed in-memory pub/sub, see [`primate/events`](/docs/events).
