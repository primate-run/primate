import is from "@rcompat/is";

export default function head(response: Response) {
  // Release timers/subscriptions owned by a discarded streaming GET body.
  // HEAD must not wait for teardown or fail because cancellation rejects
  // (for example, when application code already locked the stream).
  if (!is.null(response.body)) void response.body.cancel().catch(() => {});
  return new Response(null, {
    headers: response.headers,
    status: response.status,
    statusText: response.statusText,
  });
}
