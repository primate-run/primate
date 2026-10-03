import navigate from "#client/navigate";
import storage from "#client/storage";
import transport from "#client/transport";
import http from "@rcompat/http";

const headers = {
  Accept: http.MIME.APPLICATION_JSON,
};

async function submit(
  target: string,
  body: BodyInit | undefined,
  method: string,
): Promise<Response> {
  const { requested, response } = await transport.refetch(target, {
    body, headers, method,
  });

  if (response.redirected) {
    if (!response.ok || !transport.is_page(response)) return response;
    const { location, document } = globalThis;
    const scrollTop = document.scrollingElement?.scrollTop ?? 0;

    if (!await navigate.update(await response.json())) return response;

    storage.new({
      hash: location.hash,
      pathname: location.pathname,
      scrollTop,
    });

    const url = new URL(response.url);
    storage.push({}, url.pathname + url.search);
    return response;
  }

  if (transport.is_page(response)) {
    if (await navigate.update(await response.json())) {
      const destination = requested.pathname + requested.search;
      if (method.toUpperCase() === "GET") {
        const { location, document } = globalThis;
        storage.new({
          hash: location.hash,
          pathname: location.pathname,
          scrollTop: document.scrollingElement?.scrollTop ?? 0,
        });
        storage.push({}, destination);
      } else {
        storage.replace({}, destination);
      }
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
