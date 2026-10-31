import storage from "#client/storage";
import type Data from "#client/Data";
import { read as read_deferred } from "#client/deferred";
import { DEFERRED_MIME } from "#deferred";
import http from "@rcompat/http";
import is from "@rcompat/is";

const sameorigin = (url: URL) => url.origin === globalThis.location.origin;

const get_location = (response: Response, base: string) => {
  if (response.type === "opaqueredirect") return null;
  const location = response.headers.get("Primate-Redirect")
    ?? response.headers.get("Location");
  return !is.null(location) ? new URL(location, base) : null;
};

const redirect_status = (response: Response) => {
  const protocol = response.headers.get("Primate-Redirect-Status");
  return is.null(protocol) ? response.status : Number(protocol);
};

async function refetch(
  input: string | URL,
  init: RequestInit = {},
  max_hops = 5,
): Promise<{ redirected: boolean; requested: URL; response: Response }> {
  let url = new URL(input.toString(), globalThis.location.href);

  let method = (init.method ?? "GET").toUpperCase();
  let body = init.body;
  let hops = 0;
  let redirected = false;

  while (hops < max_hops) {
    const response = await fetch(url.pathname + url.search, {
      ...init, body, method, redirect: "manual",
    });

    if (response.type === "opaqueredirect") {
      return { redirected: true, requested: url, response };
    }

    const location = get_location(response, url.toString());
    const status = redirect_status(response);
    if (!is.null(location) && status >= 300 && status < 400) {
      if (!sameorigin(location)) {
        return { redirected: true, requested: location, response };
      }
      if (status === 303 || ((status === 301 || status === 302)
        && method === "POST")) {
        method = "GET";
        body = undefined;
      }
      url = location;
      hops++;
      redirected = true;
      continue;
    }

    return { redirected, requested: url, response };
  }
  throw new Error("Too many redirects");
}

function is_json(response: Response) {
  const raw = response.headers.get("content-type") ?? "";
  return raw.split(";")[0].trim() === http.MIME.APPLICATION_JSON;
}

function is_deferred(response: Response) {
  const raw = response.headers.get("content-type") ?? "";
  return raw.split(";")[0].trim() === DEFERRED_MIME;
}

function is_page(response: Response) {
  return (is_json(response) || is_deferred(response))
    && response.headers.get("Primate-Response") === "view";
}

async function page(response: Response): Promise<Data> {
  return is_deferred(response)
    ? await read_deferred(response)
    : await response.json() as Data;
}

async function submit(pathname: string, body: any, method: string) {
  const { requested, response } = await refetch(pathname, { body, method });

  if (is_json(response)) {
    storage.replace(undefined, requested.pathname + requested.search);
  } else {
    globalThis.location.assign(requested.toString());
  }

  return response;
}

const transport = { refetch, is_json, is_page, page, submit };

export default transport;
