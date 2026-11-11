import type { ResponseLike } from "@primate/core";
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

const is_handler = (handler: unknown): handler is Handler =>
  is.string(handler) && Object.keys(handlers).includes(handler);

function to_response(args: Dict | string): ResponseLike {
  if (is.string(args)) {
    try {
      args = JSON.parse(args);
    } catch {
      return args;
    }
  }

  if (is.dict(args)) {
    const handler = (args as Dict).handler;

    if (is_handler(handler)) {
      if (handler === "view") {
        const { component, props, options } = args as any;
        return view(
          component,
          is.text(props) ? JSON.parse(props) : {},
          is.text(options) ? JSON.parse(options) : {},
        );
      }

      if (handler === "page") {
        const { props, options } = args as any;
        return page(
          is.text(props) ? JSON.parse(props) : {},
          is.text(options) ? JSON.parse(options) : {},
        );
      }

      if (handler === "redirect") {
        const { location, status } = args as any;
        return redirect(location, status);
      }

      if (handler === "abort") {
        return abort(JSON.parse((args as any).options));
      }

      if (handler === "binary") {
        const { body, options } = args as any;
        return binary(new Blob([body]), JSON.parse(options));
      }

      if (handler === "json") {
        const { body, options } = args as any;
        return json(JSON.parse(body), JSON.parse(options));
      }

      if (handler === null_handler) return response.null();

      if (handler === "sse") {
        const { body, options } = args as any;
        return sse(io.async.Context.bind(body), JSON.parse(options));
      }

      if (handler === "text") {
        const { body, options } = args as any;
        return text(body, JSON.parse(options));
      }

      if (handler === "ws") {
        const { actions, dispose } = args as any;
        const bound = Object.fromEntries(Object.entries(actions).map(
          ([name, callback]) => [name, io.async.Context.bind(callback as any)],
        ));
        const upgrade = ws(bound);
        return (app, transfer, request) => {
          try {
            const result = upgrade(app, transfer, request);
            if (is.response(result) && result.status !== 101) dispose();
            return result;
          } catch (cause) {
            dispose();
            throw cause;
          }
        };
      }

      const { options } = args as any;
      return error(is.text(options)
        ? JSON.parse(options)
        : {});
    }
  }

  return args;
};

export default to_response;
