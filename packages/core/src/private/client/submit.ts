import navigate from "#client/navigate";
import navigation_event from "#client/navigation-event";
import storage from "#client/storage";
import transport from "#client/transport";
import http from "@rcompat/http";

const headers = {
  Accept: http.MIME.APPLICATION_JSON,
  "Primate-Navigation": "true",
};

async function submit(
  target: string,
  body: BodyInit | undefined,
  method: string,
  request_headers: HeadersInit = {},
): Promise<Response> {
  const operation = navigate.begin();
  try {
    return await submit_request(
      target, body, method, request_headers, operation);
  } finally {
    navigate.clear_state(operation);
    navigate.finish(operation);
  }
}

async function submit_request(
  target: string,
  body: BodyInit | undefined,
  method: string,
  request_headers: HeadersInit,
  operation: number,
): Promise<Response> {
  const merged_headers = new Headers(headers);
  new Headers(request_headers).forEach((value, name) => {
    merged_headers.set(name, value);
  });
  const { redirected, requested, response } = await transport.refetch(
    target,
    {
      body,
      headers: merged_headers,
      method,
      signal: navigate.signal(operation),
    },
  );
  if (!navigate.active(operation)) return response;

  if (redirected) {
    if (!response.ok || !transport.is_page(response)) {
      if (requested.origin !== globalThis.location.origin
        || response.type === "opaqueredirect") {
        globalThis.location.assign(requested.toString());
      }
      return response;
    }
    const { location, document } = globalThis;
    const scrollTop = document.scrollingElement?.scrollTop ?? 0;

    navigate.stage_state(operation, undefined);
    if (!await navigate.update(
      await transport.page(response),
      () => navigate.active(operation),
    ) || !navigate.active(operation)) return response;

    storage.new({
      hash: location.hash,
      pathname: location.pathname,
      scrollTop,
    });

    storage.push(undefined,
      requested.pathname + requested.search + requested.hash);
    navigate.clear_state(operation);
    navigate.scroll_hash(requested.hash);
    navigation_event.end("form");
    return response;
  }

  if (transport.is_page(response)) {
    navigate.stage_state(operation, undefined);
    if (await navigate.update(
      await transport.page(response),
      () => navigate.active(operation),
    ) && navigate.active(operation)) {
      const destination = requested.pathname + requested.search;
      if (method.toUpperCase() === "GET") {
        const { location, document } = globalThis;
        storage.new({
          hash: location.hash,
          pathname: location.pathname,
          scrollTop: document.scrollingElement?.scrollTop ?? 0,
        });
        storage.push(undefined, destination);
      } else {
        storage.replace(undefined, destination);
      }
      navigate.clear_state(operation);
      navigation_event.end("form");
    }
    return response;
  }

  if (transport.is_json(response)) return response;

  if (response.status === 204) return response;

  const destination = response.type !== "opaqueredirect"
    ? requested.toString()
    : new URL(target, globalThis.location.href).toString();
  globalThis.location.assign(destination);
  return response;
}

export default submit;
