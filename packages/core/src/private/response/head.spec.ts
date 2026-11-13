import head from "#response/head";
import test from "@rcompat/test";

test.case("HEAD cancels the discarded body and preserves response metadata",
  async assert => {
    let cancelled = 0;
    const original = new Response(new ReadableStream({
      cancel() { cancelled++; },
    }), {
      headers: { "Content-Length": "42", "X-Preserved": "yes" },
      status: 202,
      statusText: "Accepted for later",
    });
    const response = head(original);
    assert(response.body).equals(null);
    assert(await response.text()).equals("");
    assert(response.status).equals(202);
    assert(response.statusText).equals("Accepted for later");
    assert(response.headers.get("content-length")).equals("42");
    assert(response.headers.get("x-preserved")).equals("yes");
    assert(cancelled).equals(1);
  });

test.case("HEAD does not await hanging or rejected cancellation",
  async assert => {
  for (const cancel of [
    () => new Promise<void>(() => {}),
    () => Promise.reject(new Error("cleanup failed")),
    () => { throw new Error("cleanup threw"); },
  ]) {
    const response = head(new Response(new ReadableStream({ cancel }), {
      status: 200,
    }));
    assert(response.status).equals(200);
    assert(response.body).equals(null);
  }
  // Give rejected cleanup promises a turn; the helper must handle rejection.
  await new Promise(resolve => setTimeout(resolve, 0));
  });

test.case("HEAD tolerates bodyless, errored and locked responses",
  async assert => {
    assert(head(new Response(null, { status: 204 })).status).equals(204);
    const errored = new Response(new ReadableStream({
      start(controller) { controller.error(new Error("already failed")); },
    }));
    assert(head(errored).status).equals(200);
    const locked = new Response(new ReadableStream());
    const reader = locked.body!.getReader();
    try {
      assert(head(locked).body).equals(null);
      await new Promise(resolve => setTimeout(resolve, 0));
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
  });
