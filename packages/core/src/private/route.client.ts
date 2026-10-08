import type ResponseLike from "#response/ResponseLike";
import type ResponseFunction from "#response/ResponseFunction";
import type ContentTypeMap from "#route/ContentTypeMap";
import type RouteHandler from "#route/Handler";
import hook from "#route/hook";
import type RouteOptions from "#route/Options";
import is from "@rcompat/is";
import type { Dict, PartialDict, Unpack } from "@rcompat/type";

type InputSchema<S> = S extends { input: infer I } ? I : never;

type Body<O extends RouteOptions> =
  O extends {
    contentType: infer _CT extends keyof ContentTypeMap;
    body: infer S;
  }
  ? Unpack<InputSchema<S>>
  : O extends {
    contentType: infer CT extends keyof ContentTypeMap;
  }
  ? ContentTypeMap[CT]
  : never;

type Path<O extends RouteOptions> =
  O extends { path: infer S }
  ? Unpack<InputSchema<S>>
  : never;

type Query<O extends RouteOptions> =
  O extends { query: infer S }
  ? Unpack<InputSchema<S>>
  : Dict<string>;

type MethodMeta = {
  contentType?: string;
};

type RouteMetadata = Record<string, MethodMeta>;

type RequestMeta<O extends RouteOptions> = {
  headers?: HeadersInit;
  signal?: AbortSignal;
} & (O extends { query: unknown }
  ? { query: Query<O> | URLSearchParams }
  : { query?: Query<O> | URLSearchParams });

type Page<R> = Awaited<R> extends infer Result
  ? Result extends ResponseFunction<infer Props, unknown> ? Props : never
  : never;

type ClientResult<R> = Awaited<R> extends infer Result
  ? Result extends ResponseFunction<unknown, infer Payload> ? Payload : Result
  : never;

type ClientMethod<O extends RouteOptions, R = unknown> = MethodMeta & {
  _result?: ClientResult<R>;
  Page: Page<R>;
} & (
    Body<O> extends never
    ? Path<O> extends never
    ? (args?: RequestMeta<O>) => Promise<Response>
    : (args: { path: Path<O> } & RequestMeta<O>) => Promise<Response>
    : Path<O> extends never
    ? (args: { body: Body<O> } & RequestMeta<O>) => Promise<Response>
    : (args: { body: Body<O>; path: Path<O> } & RequestMeta<O>) =>
      Promise<Response>
  );

type ClientRoute<R> = {
  [K in keyof R]: R[K] extends {
    options: infer O extends RouteOptions;
    result?: infer Result;
  }
  ? ClientMethod<O, Result>
  : R[K] extends (...args: any[]) => infer Result
  ? ClientMethod<Record<never, never>, Result>
  : (args?: RequestMeta<Record<never, never>>) => Promise<Response>;
};

type WithResult<O extends RouteOptions, R = unknown> = {
  handler: RouteHandler<O>;
  options: O;
  result?: R;
};

type RouteHandlers = {
  [key: string]: RouteHandler | WithResult<RouteOptions>;
};

function is_with(value: unknown): value is WithResult<RouteOptions> {
  return is.object(value) &&
    "handler" in value &&
    "options" in value;
}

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

function connect<R>(handlers: RouteMetadata, path: string): ClientRoute<R> {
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
  ) as ClientRoute<R>;
}

function route<R extends RouteHandlers>(handlers: R): ClientRoute<R> & {
  connect(path: string): ClientRoute<R>;
} {
  const metadata = Object.fromEntries(
    Object.entries(handlers).map(([method, value]) => {
      const options = is_with(value) ? value.options : {};
      return [method, { contentType: options.contentType }];
    }),
  );
  const r = connect<R>(metadata, "") as ClientRoute<R> & {
    connect(path: string): ClientRoute<R>;
  };
  r.connect = (path: string) => connect<R>(metadata, path);
  return r as never;
}

route.connect = function (path: string) {
  const hydration = document.getElementById("hydration")?.textContent;
  if (is.undefined(hydration)) return connect({}, path);
  const data = JSON.parse(hydration) as {
    routes?: Record<string, RouteMetadata>;
  };
  return connect(data.routes?.[path] ?? {}, path);
};

route.with = function <O extends RouteOptions, R extends ResponseLike>(
  options: O,
  handler: RouteHandler<O, R>,
): WithResult<O, R> {
  return { handler, options };
};

route.hook = hook;

export default route;
