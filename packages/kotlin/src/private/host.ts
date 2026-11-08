import type { RequestFacade, ResponseLike } from "@primate/core";
import response from "@primate/core/response";
import http from "@rcompat/http";
import io from "@rcompat/io";
import is from "@rcompat/is";
import type { Kotlin } from "#wasm";

type Session = {
  create(value: unknown): unknown;
  destroy(): unknown;
  get(): unknown;
  set(value: unknown): unknown;
  try(): unknown;
};

type Metadata = {
  contentType: string | null;
  method: string;
};

const methods = new Set(http.methods.map(method => method.toUpperCase()));

function session_value(value: unknown) {
  return is.undefined(value) ? null : JSON.stringify(value);
}

function session_facade(session?: Session) {
  if (is.undefined(session)) {
    throw new Error(
      "Kotlin route used sessions without a session configuration",
    );
  }
  return session;
}

function convert(value: string): ResponseLike {
  const parsed = JSON.parse(value) as unknown;
  if (!is.dict(parsed) || !is.string(parsed.__PRMT__)) {
    return parsed as ResponseLike;
  }
  if (parsed.__PRMT__ === "redirect") {
    if (!is.string(parsed.location) || !is.number(parsed.status)) {
      throw new Error("invalid Kotlin redirect response");
    }
    const statuses = [300, 301, 302, 303, 304, 307, 308] as const;
    const status = statuses.find(candidate => candidate === parsed.status);
    if (!is.defined(status)) throw new Error("invalid redirect status");
    return response.redirect(parsed.location, status);
  }
  if (parsed.__PRMT__ === "error") {
    if (!is.string(parsed.body) || !is.int(parsed.status)
      || parsed.status < 400 || parsed.status > 599) {
      throw new Error("invalid Kotlin error response");
    }
    return new Response(parsed.body, { status: parsed.status });
  }
  if (parsed.__PRMT__ === "view") {
    if (!is.string(parsed.name) || !is.dict(parsed.props)) {
      throw new Error("invalid Kotlin view response");
    }
    return response.view(parsed.name, parsed.props);
  }
  return parsed as ResponseLike;
}

function registry(kotlin: Kotlin, path: string): Metadata[] {
  const parsed = JSON.parse(kotlin.registry(path)) as unknown;
  if (!is.array(parsed)) throw new Error("Kotlin registry must be an array");
  return parsed.map(entry => {
    if (!is.dict(entry) || !is.string(entry.method)
      || !methods.has(entry.method)
      || !(is.null(entry.contentType) || is.string(entry.contentType))) {
      throw new Error("invalid Kotlin route metadata");
    }
    return {
      contentType: entry.contentType,
      method: entry.method,
    };
  });
}

async function invoke(
  kotlin: Kotlin,
  method: string,
  path: string,
  request: RequestFacade,
  session?: Session,
) {
  const host = {
    cookies: io.async.Context.bind((name: string) => request.cookies.try(name)),
    headers: io.async.Context.bind((name: string) => request.headers.try(name)),
    method: request.method.toUpperCase(),
    path: io.async.Context.bind((name: string) => request.path.try(name)),
    pathname: request.url.pathname,
    query: io.async.Context.bind((name: string) => request.query.try(name)),
    url: request.url.href,
    bodyText: io.async.Context.bind(() => is.null(request.original.body)
      ? Promise.resolve("")
      : request.body.text()),
    session: {
      create: io.async.Context.bind((value: string) => Promise.resolve(
        session_facade(session).create(JSON.parse(value)),
      )),
      destroy: io.async.Context.bind(() =>
        Promise.resolve(session_facade(session).destroy())),
      get: io.async.Context.bind(async () =>
        JSON.stringify(await session_facade(session).get())),
      set: io.async.Context.bind((value: string) =>
        Promise.resolve(session_facade(session).set(JSON.parse(value)))),
      tryGet: io.async.Context.bind(async () =>
        session_value(await session_facade(session).try())),
    },
  };
  return convert(await kotlin.dispatch(method, path, host));
}

const host = { invoke, registry };

export default host;
