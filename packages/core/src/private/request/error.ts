import type RequestFacade from "#request/RequestFacade";
import request_storage from "#request/storage";
import respond from "#response/respond";
import type ServeApp from "#serve/App";
import http from "@rcompat/http";

const fallback = () => new Response(null, {
  headers: {
    "Content-Length": String(0),
    "Cache-Control": "no-cache",
  },
  status: http.Status.INTERNAL_SERVER_ERROR,
});

export default async function error(
  app: ServeApp,
  request: RequestFacade,
  cause: unknown,
) {
  app.log.error(cause);
  const error_route = app.error_route(request);
  if (error_route === undefined) return fallback();

  try {
    return await request_storage().run(request, async () =>
      respond(await error_route.handler(request))(
        app,
        { route: error_route.path },
        request,
      ) as Response);
  } catch (failure) {
    app.log.error(failure);
    return fallback();
  }
}
