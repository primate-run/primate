import type DB from "#db/DB";
import db_storage from "#db/storage";
import type { TransactionState } from "#db/storage";
import error from "#request/error";
import type RequestFacade from "#request/RequestFacade";
import abort from "#response/abort";
import session_response from "#session/response";
import type ServeApp from "#serve/App";
import http from "@rcompat/http";
import type { MaybePromise } from "@rcompat/type";
import is from "@rcompat/is";

type Next = (request: RequestFacade) => Promise<Response>;
type Hook = (request: RequestFacade, next: Next) => MaybePromise<Response>;

async function run(
  hooks: Hook[],
  request: RequestFacade,
): Promise<Response> {
  if (hooks.length === 0) {
    return new Response(null, {
      headers: {
        "Content-Length": String(0),
        "Cache-Control": "no-cache",
      },
      status: http.Status.INTERNAL_SERVER_ERROR,
    });
  }
  const [first, ...rest] = hooks;
  return await first(request, next => run(rest, next));
}

export default async function handle(app: ServeApp, request: RequestFacade) {
  // Keep scoped transactions started in one request out of the caller's
  // asynchronous context (including subsequent in-process requests).
  return await db_storage.run(new Map<DB, TransactionState>(), async () => {
    try {
      const response = await run(app.handle_hooks, request);
      return session_response.finalize(request, response);
    } catch (cause) {
      const aborted = abort.resolve(cause, request);
      if (is.defined(aborted)) {
        return session_response.finalize(request, aborted);
      }
      return session_response.finalize(request,
        await error(app, request, cause, { phase: "handle" }));
    }
  });
}
