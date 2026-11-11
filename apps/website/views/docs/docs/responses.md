---
title: Serving responses
---

# Responses
Route handlers return a `ResponseLike` value that Primate converts into a
WHATWG `Response`. You can return simple values ("implicit" responses) or use
explicit handlers from `primate/response` when you need to control all
aspects of the response.

The language tabs below show equivalent routes where supported. Go, Python,
Ruby, and Kotlin use their backend SDKs rather than importing `primate/response`.
For exact TypeScript helper overloads, options, defaults, and exported types, see the
[`primate/response` API reference](/api/response).

|Return value|Handler|Response|Notes|
|-|-|-|-|
|`string`|[text](#text)|`200 text/plain`|Serve plain text|
|`object`|[json](#json)|`200 application/json`|Serve JSON|
|`Blob`·`File`·`FileRef`|[binary](#binary)|`200 application/octet-stream`|Stream contents|
|`URL`|[redirect](#redirect)|`302`|Redirect to URL|
|—|[view](#view)|`200 text/html`|Serve frontend component|
|—|[page](#page)|`200 text/html`|Serve collocated route page|
|—|[error](#error)|`404 text/html`|Show error page|
|—|[abort](#abort)|as given|Terminate processing outside normal return flow|
|—|[ws](#websocket)|`101`|WebSocket upgrade|
|—|[sse](#server-sent-events)|`200 text/event-stream`|Server‑sent events|
|`null`|—|`204`|`new Response(null)`|
|[Response](#response)|—|as given|WHATWG `Response`|

## Text
Return strings to serve `text/plain`.

[s=responses/text/implicit]

Use the explicit `text` handler for more options.

[s=responses/text/explicit]

## JSON
Return JSON-serializable objects to serve `application/json`.

[s=responses/json/implicit]

Use the explicit `json` handler for more options.

[s=responses/json/explicit]

## Binary

Return `Blob`, `File`, `ReadableStream` or any object exposing `{ stream():
ReadableStream }` to serve `application/octet-stream` (binary data).

[s=responses/binary/implicit]

Primate attempts to read the source's name and MIME type if available. Use the
explicit `binary` handler for more options.

[s=responses/binary/explicit]

The foreign SDKs accept byte arrays for explicit binary responses; the JS/TS
helper additionally accepts streamable sources.

Use rcompat's `FileRef` to conveniently load a file from disk and stream it out.

[s=responses/binary/file-ref]

## Redirect
Return a `URL` to redirect to another address.

[s=responses/redirect/implicit]

Use the explicit `redirect` handler to vary the status or for local redirects.
String redirects are restricted to the current origin by default. Set
`allowExternal: true` explicitly for a trusted external destination; never pass
an unvalidated return URL from a request.

[s=responses/redirect/explicit]

## View
Render and serve [components](/docs/components) from the `views` directory as
`text/html`.

[s=responses/view/simple]

### Props
Populate the component with initial props.

[s=responses/view/props]

### Page
Components are embedded into your app's main HTML template at `templates/app.html`,
with the component code replacing the `%body%` placeholder. If the app template
doesn't exist, Primate falls back to its standard one.

[s=responses/view/template]

Pass a different `template` option to use another HTML template.

[s=responses/view/other-template]

### Placeholders
You can use placeholders in your HTML templates.

Placeholder names start with a letter or underscore and may contain letters,
numbers, underscores, and hyphens. Literal percent signs and text that does not
match this form are preserved.

[s=responses/view/placeholders/template]

Populate them in your routes.

[s=responses/view/placeholders/route]

### Partial
Pass a `partial: true` option to render the component without the enclosing
HTML template.

[s=responses/view/partial]

This is useful for replacing parts of the page whilst retaining the HTML template.

## Page
Render a frontend component collocated with the current route using
`response.page`. This keeps the route handler and its page component next to each
other.

Go, Python, Ruby, and Kotlin backends expose page responses too. Unlike
`view`, a page response does not specify a component filename: Core selects
the frontend page associated with the current route. Place a matching
`routes/index.svelte` alongside a root `index` route (or `Index.svelte`
alongside Kotlin's `Index.kt`), and pass props as shown below.

[s=responses/page/simple]

The matching component uses the same basename as the route and a frontend
extension.

[s=responses/page/component]

Page responses accept props and optional view options, as with `view`. The
foreign SDKs accept JSON-serializable props; deferred props are JS/TS only.

Layouts can use `response.page` too. A `+layout.ts` route looks for a collocated
`+layout` component, such as `+layout.tsx`, `+layout.svelte`, or
`+layout.vue`.

### Deferred props

Use `response.defer` for independent page or layout props that should not hold
up a client-side navigation.

```ts
import response from "primate/response";
import route from "primate/route";

export default route({
  async get() {
    const task = await loadTask();

    return response.page({
      task,
      activity: response.defer(loadActivity(task)),
      changes: response.defer(loadChanges(task)),
    });
  },
});
```

Primate sends the page and immediate props first. Each deferred prop is a
promise during client navigation, so use the frontend's normal async boundary.
For example, Svelte can await it directly.

```svelte
{#await activity}
  <p>Loading activity…</p>
{:then items}
  <Activity items={items} />
{:catch error}
  <p>Could not load activity: {error.message}</p>
{/await}
```

In React 19, unwrap the prop inside a Suspense boundary. The value is already
resolved during server rendering, so account for both forms.

```tsx
import { Suspense, use } from "react";

function Activity({ value }) {
  const items = value instanceof Promise ? use(value) : value;
  return <ActivityList items={items} />;
}

<Suspense fallback={<p>Loading activity…</p>}>
  <Activity value={activity} />
</Suspense>
```

The inferred prop type is `T | Promise<T>`. This works with native promise or
async primitives in Svelte, React, Vue, Solid, Angular, Marko, Voby, and Web
Components. Frontends without client-side rendering resolve the value normally
on the server.

Only direct page and layout props are deferred. Values nested inside another
object are not separate rendering boundaries. Initial document requests also
resolve deferred props before server rendering; streaming those requests is a
separate concern. If a deferred operation fails after navigation starts, its
prop promise rejects and the frontend boundary handles the error. Starting a
new navigation aborts the previous streamed response.

## Error
Serve a `404 Not Found` error page as `text/html`.
[s=responses/error/simple]

This handler uses the HTML file at `templates/error.html` or falls back to a
standard one provided by Primate.

[s=responses/error/template]

You can pass a custom status to this handler.

[s=responses/error/custom]

As with `view`, you can pass a different `template` option to use another HTML template.

[s=responses/error/other-template]

## Abort

Use `response.abort` when code outside a handler's normal return flow must stop
request processing with an intentional HTTP response. This includes path or
query derivations, hooks, nested helpers, and layouts.

```ts
import response from "primate/response";

const project = await Project.first({ where: { name } });

if (project === undefined) {
  response.abort({
    body: "Project not found",
    headers: { "Content-Type": "text/plain" },
    status: 404,
  });
}
```

`response.abort` throws internally and has return type `never`; do not write
`throw response.abort(...)`. It accepts either an options object with a required
HTTP status or a native `Response`.

In Go, Python, Ruby, and Kotlin, return the SDK's abort response from a route
handler instead; these backends do not expose JS/TS control-flow `abort()`.

[s=responses/abort]

An abort is expected control flow. It bypasses `+error`, error logging, and
`onError`, and does not cause the router to try a less-specific route. For an
ordinary response from a route handler, continue to return a value such as
`response.error({ status: 404 })`. Throw ordinary errors for unexpected failures
that should remain observable.

## WebSocket

Upgrade a `GET` request to `ws:` and handle `open`, `message`, and `close`
events.

[s=responses/ws]

Go and Kotlin expose typed socket callbacks; Python and Ruby use callback maps.
Each connection stays live across the Wasm boundary. The Ruby Wasm VM currently
does not initialize under Bun 1.4.4; use Node or Deno for Ruby routes.

## Server‑sent events

Push out events to the client as `text/event-stream`.

[s=responses/sse]

`response.sse` receives a setup function. Return a cleanup function to stop
timers, unsubscribe from event channels, or release any other resources when the
client disconnects.

```ts
return response.sse(source => {
  const timer = setInterval(() => {
    source.send("tick", Date.now());
  }, 1000);

  return () => clearInterval(timer);
});
```

Named events must use a non-empty, single-line name without control characters.
Call `source.send(data)` with one string argument to send a default `message`
event without a custom event name in JS/TS. The foreign SDKs accept JSON-serializable
values and encode them before passing them to Core; Go names events with
`SendEvent(name, data)`.

Call `source.close()` to end the stream from the server. This closes the
response cleanly and runs the returned cleanup function. Cleanup runs exactly
once whether the server closes the stream or the client disconnects.

For app-level pub/sub, use [`primate/events`](/docs/events) and return the
unsubscribe function from the SSE setup.
For a longer JS/TS example see [Stream events with SSE](/guides/responses/stream-events-with-sse);
the SDK-specific callback signatures are shown in the language tabs above.

## Response

Return a custom `Response`.

[s=responses/Response]

Native WHATWG `Response` objects are a JS/TS return option, not an SDK helper
in the four Wasm backends. Use their explicit response types instead. An empty
`204` response has its own cross-language helper:

[s=responses/null]
