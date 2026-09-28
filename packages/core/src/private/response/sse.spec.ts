import sse from "#response/sse";
import test from "@rcompat/test";

type Body = Parameters<typeof sse>[0];
type Source = Parameters<Body>[0];

const app = {
  media(mime: string, init?: ResponseInit) {
    return { ...init, headers: { "content-type": mime } };
  },
  respond(body: BodyInit, init?: ResponseInit) {
    return new Response(body, init);
  },
};

const render = (body: Body) => (sse(body) as any)(app) as Response;

test.case("server closes SSE stream and cleans up once", async assert => {
  let source: Source;
  let cleanups = 0;
  const response = render(_source => {
    source = _source;
    return () => cleanups++;
  });
  const reader = response.body!.getReader();

  source!.send("message", "hello");
  const event = await reader.read();
  assert(new TextDecoder().decode(event.value))
    .equals("event: message\ndata:\"hello\"\n\n");

  source!.close();
  source!.close();
  assert((await reader.read()).done).equals(true);
  await reader.cancel();
  assert(cleanups).equals(1);
});

test.case("synchronous SSE close runs returned cleanup", async assert => {
  let cleanups = 0;
  const response = render(source => {
    source.close();
    source.send("ignored", true);
    return () => cleanups++;
  });

  assert(await response.text()).equals("");
  assert(cleanups).equals(1);
});

test.case("client SSE cancellation cleans up once", async assert => {
  let source: Source;
  let cleanups = 0;
  const response = render(_source => {
    source = _source;
    return () => cleanups++;
  });
  const reader = response.body!.getReader();

  await reader.cancel();
  source!.close();
  source!.send("ignored", true);
  assert(cleanups).equals(1);
});
