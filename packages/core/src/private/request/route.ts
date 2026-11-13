import E from "#errors";
import canonical from "#route/canonical";
import type { RequestErrorPhase } from "#module/RequestError";
import type RequestHook from "#module/RequestHook";
import handle_error from "#request/error";
import type RequestFacade from "#request/RequestFacade";
import RouteFailure from "#request/RouteFailure";
import abort from "#response/abort";
import response_error from "#response/error";
import response_json from "#response/json";
import respond from "#response/respond";
import type ResponseLike from "#response/ResponseLike";
import type RouteHandler from "#route/Handler";
import type ServeApp from "#serve/App";
import std_error from "@rcompat/error";
import http from "@rcompat/http";
import type { Dict, MaybePromise, UnknownFunction } from "@rcompat/type";
import ParseError from "pema/ParseError";
import is from "@rcompat/is";

type RouteResult = {
  request: RequestFacade;
  response: ResponseLike;
};

const result = (request: RequestFacade, response: ResponseLike): RouteResult =>
  ({ request, response });

type InternalNext = (r: RequestFacade) => MaybePromise<RouteResult>;
type InternalHook = (r: RequestFacade, next: InternalNext) =>
  MaybePromise<RouteResult>;

class LayoutFailure {
  readonly cause: unknown;

  constructor(cause: unknown) {
    this.cause = cause;
  }
}

function wrap_hook(h: RequestHook): InternalHook {
  return async (request, next) => {
    let downstream: RouteResult | undefined;
    const state = { called_next: false };

    const response = await (h as UnknownFunction)(
      request,
      async (r: RequestFacade) => {
        if (state.called_next) throw E.hook_reused_next();
        state.called_next = true;
        downstream = await next(r);
        return downstream.response;
      },
    );

    // hook returned nothing
    if (is.undefined(response)) {
      if (state.called_next) throw E.hook_no_return();
      throw E.hook_bad_return();
    }

    // If the hook called next(), preserve the downstream request (mutations),
    // allow the hook to override the response by returning something else.
    return is.defined(downstream)
      ? result(downstream.request, response as ResponseLike)
      : result(request, response as ResponseLike);
  };
}

async function run(
  hooks: InternalHook[],
  request: RequestFacade,
): Promise<RouteResult> {
  const [first, ...rest] = hooks;
  if (is.undefined(first)) return result(request, new Response());
  if (rest.length === 0) {
    return first(request, async r => result(r, new Response()));
  }
  return first(request, r => run(rest, r));
}

export default async function (app: ServeApp, partial_request: RequestFacade) {
  let errorRoute: { handler: RouteHandler; path: string } | undefined;
  let phase: RequestErrorPhase = "match";
  let route_path: string | undefined;
  let request = partial_request;

  try {
    let route;
    try {
      route = await app.route(partial_request);
    } catch (cause) {
      if (cause instanceof RouteFailure) {
        route_path = cause.route;
        throw cause.cause;
      }
      throw cause;
    }

    if (is.undefined(route)) {
      const pathname = canonical(partial_request.url.pathname);
      app.log.trace`no route for pathname ${pathname}`;
      return response_error()(app, {}, partial_request) as Response;
    }

    const {
      errors, hooks = [], layouts, handler, is_head, path,
      canonical: route_id,
    } = route;

    errorRoute = errors[0];
    route_path = route_id;

    const internal_hooks = app.route_hooks.map(wrap_hook);
    const route_hooks = hooks.map(wrap_hook);
    const last: InternalHook = async (req, _next) =>
      result(req, await handler(req));

    phase = "handler";
    const route_result = await run(
      [...internal_hooks, ...route_hooks, last],
      route.request);
    request = route_result.request;

    const rendered_layouts = layouts.map(({
      handler: layout_handler,
      path: layout_path,
    }) => async (
      render_app: ServeApp,
      transfer: Dict,
      layout_request: RequestFacade,
    ) => {
      let response: ResponseLike;
      try {
        response = await layout_handler(layout_request);
      } catch (cause) {
        throw new LayoutFailure(cause);
      }
      return is.function(response)
        ? (response as UnknownFunction)(render_app, {
          ...transfer,
          route: layout_path,
        }, layout_request)
        : response;
    });

    phase = "render";
    const full = await respond(route_result.response)(app, {
      route: path,
      layouts: rendered_layouts,
    }, request) as Response;

    return is_head
      ? new Response(null, { headers: full.headers, status: full.status })
      : full;
  } catch (caught) {
    const failure = caught instanceof LayoutFailure ? caught.cause : caught;
    if (caught instanceof LayoutFailure) phase = "layout";
    const aborted = abort.resolve(failure, request);
    if (is.defined(aborted)) return aborted;
    if (std_error.CodeError.matches(failure, E.Code.request_body_too_large)) {
      return response_json({ error: failure.message }, { status: 413 })(
        app, {}, request) as Response;
    }
    if (ParseError.is(failure)) {
      return response_json(failure.toJSON(),
        { status: http.Status.BAD_REQUEST })(app, {}, request) as Response;
    }
    if (std_error.CodeError.matches(
      failure,
      E.Code.request_content_type_mismatch,
    )) {
      return response_json(
        { error: failure.message },
        { status: http.Status.UNSUPPORTED_MEDIA_TYPE },
      )(app, {}, request) as Response;
    }
    return handle_error(app, request, failure, {
      error_route: errorRoute,
      phase,
      route: route_path,
    });
  }
};
