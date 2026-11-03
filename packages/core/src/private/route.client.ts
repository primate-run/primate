import type ResponseLike from "#response/ResponseLike";
import type ResponseFunction from "#response/ResponseFunction";
import client from "#route/client";
import type ContentTypeMap from "#route/ContentTypeMap";
import type RouteHandler from "#route/Handler";
import hook from "#route/hook";
import type RouteOptions from "#route/Options";
import is from "@rcompat/is";
import type { Dict, Unpack } from "@rcompat/type";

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

type ClientMethod<O extends RouteOptions, R = unknown> = {
  contentType?: string;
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

function route<R extends RouteHandlers>(handlers: R): ClientRoute<R> {
  const metadata = Object.fromEntries(
    Object.entries(handlers).map(([method, value]) => {
      const options = is_with(value) ? value.options : {};
      return [method, { contentType: options.contentType }];
    }),
  );
  return client.connect<ClientRoute<R>>(metadata, "");
}

route.with = function <O extends RouteOptions, R extends ResponseLike>(
  options: O,
  handler: RouteHandler<O, R>,
): WithResult<O, R> {
  return { handler, options };
};

route.hook = hook;

export default route;
