import HANDLER_PROPERTY from "#handler-property";
import unwrap from "#unwrap";
import type { ResponseFunction, ResponseLike } from "@primate/core";
import response from "@primate/core/response";
import io from "@rcompat/io";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";
import type { PyProxy } from "pyodide/ffi";

const { abort, binary, error, json, page, redirect, sse, text, view, ws } =
  response;

const handlers = {
  abort, binary, error, json, null: response.null, page, redirect, sse, text,
  view, ws,
};
type Handler = keyof typeof handlers;
const null_handler: Handler = "null";

type ViewParameters = Parameters<typeof view>;
type RedirectParameters = Parameters<typeof redirect>;
type ErrorParameters = Parameters<typeof error>;

function destroy(value: unknown) {
  if (is.dict(value) && is.function(value.destroy)) {
    (value as { destroy(): void }).destroy();
  }
}

const handle_handler = (handler: Handler, args: Dict) => {
  if (handler === "view") {
    const { name, options, props } = args as {
      name: ViewParameters[0];
      options: ViewParameters[2];
      props: ViewParameters[1];
    };
    return view(name, props, options);
  }
  if (handler === "page") {
    return page(args.props as Dict, args.options as any);
  }
  if (handler === "redirect") {
    const { location, status } = args as {
      location: RedirectParameters[0];
      status: RedirectParameters[1];
    };
    return redirect(location, status);
  }

  if (handler === "abort") return abort(args.options as any);
  if (handler === "binary") {
    const body = Uint8Array.from(args.body as ArrayLike<number>);
    return binary(new Blob([body]), args.options as any);
  }
  if (handler === "json") return json(args.body, args.options as any);
  if (handler === null_handler) return response.null();
  if (handler === "sse") {
    const body = args.body as any;
    return sse(io.async.Context.bind(source => {
      let cleanup: any;
      try {
        cleanup = body(source);
      } finally {
        destroy(body);
      }
      if (!is.function(cleanup)) return undefined;
      return () => {
        try {
          cleanup();
        } finally {
          destroy(cleanup);
        }
      };
    }), args.options as any);
  }
  if (handler === "text") return text(args.body as string, args.options as any);
  if (handler === "ws") {
    const actions = args.actions as Dict<any>;
    const close = actions.close;
    const message = actions.message;
    const open = actions.open;
    const release = () => Object.values(actions).forEach(destroy);
    return ws({
      close: io.async.Context.bind((socket, code, reason) => {
        try {
          if (is.function(close)) close(socket, code, reason);
        } finally {
          release();
        }
      }),
      message: io.async.Context.bind((socket, value) => {
        if (is.function(message)) message(socket, value);
      }),
      open: io.async.Context.bind(socket => {
        if (is.function(open)) open(socket);
      }),
    });
  }

  const { options } = args as {
    options: ErrorParameters[0];
  };
  return error(options);
};

function is_handler(x: unknown): x is Handler {
  return is.string(x) && Object.keys(handlers).includes(x);
}

function to_response(args: Dict | PyProxy | undefined): ResponseLike {
  if (is.undefined(args)) return null;
  const unwrapped = unwrap(args as PyProxy);

  const handler = unwrapped[HANDLER_PROPERTY];

  return is_handler(handler)
    ? handle_handler(handler, unwrapped) as ResponseFunction
    : unwrapped;
};

export default to_response;
