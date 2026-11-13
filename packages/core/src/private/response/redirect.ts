import type ResponseFunction from "#response/ResponseFunction";
import http from "@rcompat/http";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

type Redirection =
  | 300 // MULTIPLE_CHOICES
  | 301 // MOVED_PERMANENTLY
  | 302 // FOUND
  | 303 // SEE_OTHER
  | 304 // NOT_MODIFIED
  // 305 USE_PROXY (deprecated)
  // 306 SWITCH_PROXY (reserved)
  | 307 // TEMPORARY_REDIRECT
  | 308 // PERMANENT_REDIRECT
  ;

type RedirectObject = {
  // must start with "/"
  pathname: string;
  query?: Dict<boolean | null | number | string | undefined>;
};

type RedirectTarget = RedirectObject | string;

type RedirectOptions = {
  // allow absolute external redirects. Default: false (same-origin only)
  allowExternal?: boolean;
  // base for relative paths and origin comparison; default request.url
  base?: string | URL;
  // max allowed Location header size (bytes), default 2048
  maxLocationBytes?: number;
};

type RedirectInit = {
  headers?: HeadersInit;
  status?: Redirection;
} & Omit<ResponseInit, "headers" | "status"> & RedirectOptions;

function encode_pathname(pathname: string): string {
  if (!pathname.startsWith("/")
    || pathname.startsWith("//")
    || pathname.includes("\\")) {
    throw new TypeError("redirect pathname must be an origin-form path");
  }
  return pathname.split("/")
    .map((segment, index) => index === 0 ? "" : encodeURIComponent(segment))
    .join("/");
}

function search(query?: RedirectObject["query"]): string {
  if (is.undefined(query)) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (!is.nullish(value)) params.append(key, String(value));
  }
  const value = params.toString();
  return value === "" ? "" : `?${value}`;
}

function stringify(target: RedirectTarget): string {
  return is.text(target)
    ? target
    : encode_pathname(target.pathname) + search(target.query);
}

function normalize(
  target: RedirectTarget,
  request_url: URL,
  options: RedirectOptions,
): string {
  const location = stringify(target);
  if (/\r|\n/.test(location)) {
    throw new TypeError("redirect location must fit on one line");
  }
  if (location.includes("\\")) {
    throw new TypeError("redirect location must not contain backslashes");
  }

  const base = new URL(String(options.base ?? request_url));
  const url = new URL(location, base);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("redirect location must use HTTP or HTTPS");
  }
  if (options.allowExternal !== true && url.origin !== base.origin) {
    throw new TypeError("external redirects require allowExternal");
  }

  const absolute = /^[a-z][a-z\d+.-]*:/i.test(location)
    || location.startsWith("//");
  // Dot-segment removal can produce a pathname starting with // even after
  // the origin check passes. Never emit that as a same-origin reference.
  const pathname = options.allowExternal === true
    ? url.pathname
    : url.pathname.replace(/^\/+/, "/");
  const normalized = options.allowExternal === true && absolute
    ? url.toString()
    : pathname + url.search + url.hash;
  const max = options.maxLocationBytes ?? 2048;
  if (!is.safeint(max) || max < 0) {
    throw new TypeError("maxLocationBytes must be a non-negative integer");
  }
  if (new TextEncoder().encode(normalized).byteLength > max) {
    throw new TypeError("redirect location exceeds maxLocationBytes");
  }
  return normalized;
}

/** Redirect a request to a same-origin location by default. */
export default function redirect(
  target: RedirectTarget,
  status_or_init: Redirection | RedirectInit = {},
): ResponseFunction<never> {
  const init = is.number(status_or_init)
    ? { status: status_or_init }
    : status_or_init;

  return (app, _transfer, request) => {
    const location = normalize(target, request.url, init);
    const {
      allowExternal: _allow_external,
      base: _base,
      headers: initial_headers,
      maxLocationBytes: _max_location_bytes,
      status = http.Status.FOUND,
      ...response_init
    } = init;
    const client = request.headers.try("Primate-Navigation") === "true";
    const headers = new Headers(initial_headers);
    headers.delete("Location");
    headers.delete("Primate-Redirect");
    headers.delete("Primate-Redirect-Status");
    headers.set("Content-Length", "0");
    headers.set("Cache-Control", "no-cache");
    if (client) {
      headers.set("Primate-Redirect", location);
      headers.set("Primate-Redirect-Status", String(status));
    } else {
      headers.set("Location", location);
    }
    return app.respond(null, {
      ...response_init,
      headers: Object.fromEntries(headers),
      status: client ? http.Status.NO_CONTENT : status,
    });
  };
}

export type { RedirectInit, RedirectOptions, RedirectTarget };
