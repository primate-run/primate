import HANDLER_PROPERTY from "#handler-property";
import type { ResponseFunction, ResponseLike } from "@primate/core/index";
import response from "@primate/core/response";
import io from "@rcompat/io";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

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

function handle_handler(handler: Handler, args: Dict) {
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
    return sse(io.async.Context.bind(args.body as any), args.options as any);
  }
  if (handler === "text") return text(args.body as string, args.options as any);
  if (handler === "ws") {
    const actions = args.actions as Dict;
    const bound = Object.fromEntries(Object.entries(actions).map(
      ([name, callback]) => [name, io.async.Context.bind(callback as any)],
    ));
    return ws(bound);
  }

  const { options } = args as {
    options: ErrorParameters[0];
  };
  return error(options);
};

function is_handler(x: unknown): x is Handler {
  return is.string(x) && Object.keys(handlers).includes(x);
}

function to_response(args: Dict | null): ResponseLike {
  if (is.null(args)) return null;
  const handler = args[HANDLER_PROPERTY];

  return is_handler(handler)
    ? handle_handler(handler, args) as ResponseFunction
    : args;
};

export default to_response;
