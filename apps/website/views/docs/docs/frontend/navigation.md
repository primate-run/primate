---
title: Client navigation
---

# Client navigation

Use `primate/client` to navigate from browser code without a full page reload.
It is useful for interactions that happen outside a link, such as a desktop
notification click.

```ts
import client from "primate/client";

await client.navigate("/projects/42");
```

`client.navigate()` is available only in browser code. Call it from a hydrated
frontend component, event handler, or other client-side module; do not call it
while rendering on the server.

## Destinations

Pass either a relative or absolute URL:

```ts
await client.navigate("projects/42");
await client.navigate("/projects/42?tab=activity");
await client.navigate("https://app.example.com/projects/42");
```

Relative URLs resolve from the current page. Same-origin destinations use
Primate's SPA navigation: Primate fetches and updates the current frontend
without a full document reload, updates browser history, and scrolls to a hash
target when one is present.

External destinations use normal browser navigation instead:

```ts
await client.navigate("https://example.com");
```

This lets application code use the same method without checking whether a URL
belongs to the current app.

## Notification example

For example, navigate when a notification is clicked:

```ts
import client from "primate/client";

notification.addEventListener("click", () => {
  void client.navigate(`/projects/${project.id}`);
});
```

Use `void` when the caller does not need to wait for the navigation to finish.

## Links and events

Primate automatically intercepts ordinary same-origin links after hydration, so
you usually do not need to call `client.navigate()` from an anchor's click
handler. For custom link handling, pass the click event as the optional second
argument:

```ts
link.addEventListener("click", event => {
  void client.navigate(link.href, event);
});
```

For same-origin URLs, the event is prevented and the SPA navigation runs. For
external URLs, the event is left untouched so the browser performs its normal
link navigation.

## Query strings and hashes

Query strings and hashes are preserved:

```ts
await client.navigate("/search?q=primate#results");
```

Navigating to a different query string on the current route performs an SPA
navigation. Navigating to a hash on the current route updates history and
scrolls to the matching element.

See [Frontends](/docs/frontend) for frontend setup and the available hydrated
frontend integrations.
