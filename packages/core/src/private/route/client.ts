import is from "@rcompat/is";
import type { Dict, PartialDict } from "@rcompat/type";

type MethodMeta = {
  contentType?: string;
};

type RouteMetadata = Record<string, MethodMeta>;

function serialize_body(contentType: string | undefined, body: unknown) {
  if (is.undefined(body)) return undefined;
  if (contentType === "application/json") return JSON.stringify(body);
  if (contentType === "application/x-www-form-urlencoded") {
    return body instanceof URLSearchParams
      ? body
      : new URLSearchParams(body as Dict<string>);
  }
  return body as BodyInit;
}

function headers(contentType: string | undefined): HeadersInit {
  if (is.undefined(contentType)) return {};
  if (contentType === "multipart/form-data") return {};
  return { "Content-Type": contentType };
}

function with_query(path: string, query?: Dict<string> | URLSearchParams) {
  if (is.undefined(query)) return path;
  const params = query instanceof URLSearchParams
    ? query
    : new URLSearchParams(query);
  const search = params.toString();
  if (search === "") return path;
  return `${path}${path.includes("?") ? "&" : "?"}${search}`;
}

function connect<R>(handlers: RouteMetadata, path: string): R {
  return Object.fromEntries(
    Object.entries(handlers).map(([method, { contentType }]) => {
      const fn = async (args: {
        body?: unknown;
        path?: PartialDict<string>;
        query?: Dict<string> | URLSearchParams;
        headers?: HeadersInit;
        signal?: AbortSignal;
      } = {}) => {
        const resolved = is.defined(args.path)
          ? path.replace(
            /\[{1,2}\.{0,3}([^\]]+)\]{1,2}/g,
            (match, key) => {
              const is_rest = match.includes("...");
              const is_optional = match.startsWith("[[");
              const value = args.path![key];
              if (is.undefined(value)) return is_optional ? "" : match;
              return is_rest ? value : encodeURIComponent(value);
            },
          )
          : path;

        return fetch(with_query(resolved, args.query), {
          method: method.toUpperCase(),
          headers: {
            ...headers(contentType),
            ...(args.headers ?? {}),
          },
          body: serialize_body(contentType, args.body),
          signal: args.signal,
        });
      };

      return [method, Object.assign(fn, { contentType })];
    }),
  ) as R;
}

function hydrate<R>(route: string, path = route): R {
  const hydration = document.getElementById("hydration")?.textContent;
  if (is.undefined(hydration)) return connect({}, path);
  const data = JSON.parse(hydration) as {
    routes?: Record<string, RouteMetadata>;
  };
  return connect(data.routes?.[route] ?? {}, path);
}

const client = { connect, hydrate };

export type { RouteMetadata };
export default client;
