import type RequestFacade from "#request/RequestFacade";
import is from "@rcompat/is";

const pending = new WeakMap<RequestFacade, (response: Response) => void>();

function register(
  request: RequestFacade,
  callback: (response: Response) => void,
) {
  pending.set(request, callback);
}

function finalize(request: RequestFacade, response: Response) {
  const callback = pending.get(request);
  pending.delete(request);
  if (is.undefined(callback)) return response;
  try {
    callback(response);
  } catch (error) {
    // Fetch-created redirects can have immutable headers. Keep the original
    // body/status and give the pending cookie mutable response headers.
    if (!(error instanceof TypeError) || response.status === 0) {
      throw error;
    }
    const mutable = new Response(response.body, {
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    });
    callback(mutable);
    return mutable;
  }
  return response;
}

const session_response = { finalize, register };

export default session_response;
