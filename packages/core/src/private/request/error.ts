import type { RequestErrorPhase } from "#module/RequestError";
import type RequestFacade from "#request/RequestFacade";
import observed from "#request/observed";
import request_storage from "#request/storage";
import abort from "#response/abort";
import respond from "#response/respond";
import type RouteHandler from "#route/Handler";
import type ServeApp from "#serve/App";
import http from "@rcompat/http";
import is from "@rcompat/is";

type Options = {
  phase: RequestErrorPhase;
  route?: string;
  error_route?: { handler: RouteHandler; path: string };
};

const fallback = () => new Response(null, {
  headers: {
    "Content-Length": String(0),
    "Cache-Control": "no-cache",
  },
  status: http.Status.INTERNAL_SERVER_ERROR,
});

async function error(
  app: ServeApp,
  request: RequestFacade,
  cause: unknown,
  options: Options,
) {
  return await request_storage().run(request, async () => {
    await app.observe_error({
      cause: observed.original_cause(cause),
      phase: options.phase,
      request,
      route: options.route,
    });
    app.log.error(cause);

    try {
      const error_route = options.error_route ?? app.error_route(request);
      if (is.undefined(error_route)) return error.fallback();

      return await respond(await error_route.handler(request))(
        app,
        { route: error_route.path },
        request,
      ) as Response;
    } catch (failure) {
      const aborted = abort.resolve(failure, request);
      if (is.defined(aborted)) return aborted;
      await app.observe_error({
        cause: observed.original_cause(failure),
        phase: "error-handler",
        request,
        route: options.route,
      });
      app.log.error(failure);
      return error.fallback();
    }
  });
}

error.fallback = fallback;

export default error;
