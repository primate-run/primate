import type RequestFacade from "#request/RequestFacade";
import is from "@rcompat/is";
import type { ValidStatus } from "@rcompat/http";

type AbortOptions = Omit<ResponseInit, "status"> & {
  body?: BodyInit | null;
  status: ValidStatus;
};

class ResponseAbort {
  readonly response: Response;

  constructor(response: Response) {
    this.response = response;
  }
}

function abort(response: Response): never;
function abort(options: AbortOptions): never;
function abort(input: AbortOptions | Response): never {
  if (is.response(input)) throw new ResponseAbort(input);

  const { body = null, ...init } = input;
  throw new ResponseAbort(new Response(body, init));
}

function resolve_abort(cause: unknown, request: RequestFacade) {
  if (!(cause instanceof ResponseAbort)) return undefined;
  const response = cause.response;
  return request.method === "head"
    ? new Response(null, {
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    })
    : response;
}

abort.resolve = resolve_abort;

export default abort;
