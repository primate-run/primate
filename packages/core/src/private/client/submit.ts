import navigate from "#client/navigate";
import storage from "#client/storage";
import transport from "#client/transport";
import http from "@rcompat/http";

const headers = {
  Accept: http.MIME.APPLICATION_JSON,
};

async function submit(
  pathname: string,
  body: any,
  method: string,
): Promise<Response> {
  const { requested, response } = await transport.refetch(pathname, {
    body, headers, method,
  });

  if (response.redirected) {
    if (!response.ok || !transport.is_json(response)) return response;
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

  if (transport.is_json(response)) {
    if (response.ok) {
      await navigate.update(await response.json());
      storage.replace({}, requested.pathname + requested.search);
    }
    return response;
  }

  if (response.status === 204) return response;

  const target = response.type !== "opaqueredirect"
    ? requested.toString()
    : new URL(pathname, globalThis.location.href).toString();
  globalThis.location.assign(target);
  return response;
}

export default submit;
