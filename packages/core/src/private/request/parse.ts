import RequestBag from "#request/RequestBag";
import RequestBody from "#request/RequestBody";
import type { BodyLimits } from "#request/body-limits";
import RequestContext from "#request/RequestContext";
import RequestContextStore from "#request/RequestContextStore";
import type RequestFacade from "#request/RequestFacade";
import sContext from "#request/sContext";
import logger from "#logger";
import type { Method } from "@rcompat/http";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

function decode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

function normalize(k: any) {
  return k.toLowerCase();
}

function header_bag(request: Request) {
  const headers = Object.fromEntries([...request.headers].map(([k, v]) =>
    [k.toLowerCase(), v] as const));
  return new RequestBag(headers, "headers", { normalize });
}

function cookie_bag(request: Request) {
  const header = request.headers.get("cookie");
  const values = is.string(header) && header.length > 0
    ? header.split(";").map(s => s.trim()).filter(Boolean).map(s => {
      const i = s.indexOf("=");
      const key = i === -1 ? s : s.slice(0, i);
      const value = i === -1 ? "" : s.slice(i + 1);
      return [decode(key), decode(value)] as const;
    })
    : [];
  const entries = Object.fromEntries(values);
  return new RequestBag(entries, "cookies", {
    raw: header ?? "",
  });
}

function query_bag(url: URL) {
  return new RequestBag(Object.fromEntries(url.searchParams), "query", {
    normalize,
    raw: url.search,
  });
}

function path_bag(url: URL) {
  return new RequestBag(Object.create(null), "path", { raw: url.pathname });
}

function parse(
  request: Request,
  log: ReturnType<typeof logger> = logger(),
  limits?: BodyLimits,
): RequestFacade {
  const url = new URL(request.url);
  const context = new RequestContextStore();
  const facade: RequestFacade = {
    body: new RequestBody(request, undefined, limits),
    method: request.method.toLowerCase() as Method,
    cookies: cookie_bag(request),
    context: new RequestContext(context),
    forward(to: string, headers?: Dict<string>) {
      return fetch(to, {
        body: request.body,
        duplex: "half",
        headers: {
          ...headers,
          "Content-Type": request.headers.get("Content-Type"),
        },
        method: request.method,
      } as RequestInit);
    },
    headers: header_bag(request),
    original: request,
    path: path_bag(url),
    query: query_bag(url),
    target: url.pathname + url.search,
    url,
    has(key) {
      log.deprecate("request.has()", "request.context.has()");
      return this.context.has(key);
    },
    try<T>(key: string) {
      log.deprecate("request.try()", "request.context.try()");
      return this.context.try<T>(key);
    },
    get<T>(key: string) {
      log.deprecate("request.get()", "request.context.get()");
      return this.context.get<T>(key);
    },

    set(key: string, value: unknown | ((prev: unknown) => unknown)) {
      log.deprecate("request.set()", "request.context.set()");
      this.context.set(key, value);
      return this;
    },

    delete(key: string) {
      log.deprecate("request.delete()", "request.context.delete()");
      this.context.delete(key);
      return this;
    },

    toJSON() {
      return {
        path: this.path.toJSON(),
        query: this.query.toJSON(),
        url: this.url,
      };
    },

    [sContext]: context,
  };

  return facade;
};

export default parse;
