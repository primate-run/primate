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
const null_handler = "null";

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

function socket_host(socket: any) {
  return {
    get bufferedAmount() { return socket.bufferedAmount; },
    get protocol() { return socket.protocol; },
    get readyState() { return socket.readyState; },
    close(code: number, reason: string) { socket.close(code, reason); },
    sendBinary(data: string) {
      socket.send(new Uint8Array(JSON.parse(data)));
    },
    sendText(data: string) { socket.send(data); },
  };
}

function convert(kotlin: Kotlin, value: string): ResponseLike {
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
    return response.error({
      body: parsed.body,
      status: parsed.status as any,
      template: is.string(parsed.template) ? parsed.template : undefined,
    });
  }
  if (parsed.__PRMT__ === "view") {
    if (!is.string(parsed.name) || !is.dict(parsed.props)) {
      throw new Error("invalid Kotlin view response");
    }
    return response.view(parsed.name, parsed.props);
  }
  if (parsed.__PRMT__ === "page") {
    if (!is.dict(parsed.props) || !is.dict(parsed.options)) {
      throw new Error("invalid Kotlin page response");
    }
    return response.page(parsed.props, parsed.options);
  }
  if (parsed.__PRMT__ === "abort") {
    if (!is.int(parsed.status) || parsed.status < 100 || parsed.status > 599
      || !(is.null(parsed.body) || is.string(parsed.body))
      || !is.dict(parsed.headers)) {
      throw new Error("invalid Kotlin abort response");
    }
    return response.abort({
      body: parsed.body,
      headers: parsed.headers as Record<string, string>,
      status: parsed.status as any,
    });
  }
  if (parsed.__PRMT__ === "binary") {
    if (!is.array(parsed.body)) {
      throw new Error("invalid Kotlin binary response");
    }
    return response.binary(new Blob([new Uint8Array(parsed.body as number[])]),
      is.dict(parsed.options) ? parsed.options : undefined);
  }
  if (parsed.__PRMT__ === "json") {
    return response.json(parsed.body,
      is.dict(parsed.options) ? parsed.options : undefined);
  }
  if (parsed.__PRMT__ === null_handler) return response.null();
  if (parsed.__PRMT__ === "text") {
    if (!is.string(parsed.body)) {
      throw new Error("invalid Kotlin text response");
    }
    return response.text(parsed.body,
      is.dict(parsed.options) ? parsed.options : undefined);
  }
  if (parsed.__PRMT__ === "sse") {
    if (!is.int(parsed.id)) throw new Error("invalid Kotlin SSE response");
    return response.sse(io.async.Context.bind(source => {
      try {
        kotlin.sseStart(parsed.id as number, {
          close: () => source.close(),
          send: (data: string) => source.send(JSON.parse(data)),
          sendEvent: (name: string, data: string) =>
            source.send(name, JSON.parse(data)),
        });
      } catch (error) {
        kotlin.sseClose(parsed.id as number);
        throw error;
      }
      return () => kotlin.sseClose(parsed.id as number);
    }), is.dict(parsed.options) ? parsed.options : undefined);
  }
  if (parsed.__PRMT__ === "ws") {
    if (!is.int(parsed.id)) {
      throw new Error("invalid Kotlin WebSocket response");
    }
    const id = parsed.id as number;
    const upgrade = response.ws({
      close: io.async.Context.bind((socket, code, reason) => {
        kotlin.wsClose(id, socket_host(socket), code, reason);
      }),
      message: io.async.Context.bind((socket, message) => {
        const binary = !is.string(message);
        kotlin.wsMessage(id, socket_host(socket), binary
          ? JSON.stringify([...message])
          : message, binary);
      }),
      open: io.async.Context.bind(socket => {
        kotlin.wsOpen(id, socket_host(socket));
      }),
    });
    return (app, transfer, request) => {
      try {
        const result = upgrade(app, transfer, request);
        if (is.response(result) && result.status !== 101) {
          kotlin.wsDiscard(id);
        }
        return result;
      } catch (error) {
        kotlin.wsDiscard(id);
        throw error;
      }
    };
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
  return convert(kotlin, await kotlin.dispatch(method, path, host));
}

const host = { invoke, registry };

export default host;
