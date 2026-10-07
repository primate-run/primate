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

function consume(input: string, last_event_id = "") {
  const events: { data: string; lastEventId: string; type: string }[] = [];
  let data: string[] = [];
  let type = "message";
  for (const line of input.split("\n")) {
    if (line === "") {
      if (data.length > 0) {
        events.push({
          data: data.join("\n"), lastEventId: last_event_id, type,
        });
      }
      data = [];
      type = "message";
      continue;
    }
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const raw = colon === -1 ? "" : line.slice(colon + 1);
    const value = raw.startsWith(" ") ? raw.slice(1) : raw;
    if (field === "data") data.push(value);
    if (field === "event") type = value;
    if (field === "id" && !value.includes("\0")) last_event_id = value;
  }
  return { events, last_event_id };
}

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

test.case("rejects control lines in event names", async assert => {
  let source: Source;
  const response = render(_source => {
    source = _source;
  });

  for (const name of [
    "",
    "update\nid: injected\nevent: forged",
    "update\rid: injected",
    "update\0forged",
    "update\tforged",
    "update\u007fforged",
  ]) {
    assert(() => source!.send(name, { ok: true })).throws(TypeError);
  }
  assert(() => source!.send("", undefined)).throws(TypeError);
  source!.send("update", { ok: true });
  source!.close();

  const parsed = consume(await response.text(), "trusted");
  assert(parsed.events).equals([{
    data: JSON.stringify({ ok: true }),
    lastEventId: "trusted",
    type: "update",
  }]);
  assert(parsed.last_event_id).equals("trusted");
});

test.case("supports data-only messages without an event name", async assert => {
  const response = render(source => {
    source.send("");
    source.send("hello");
    source.close();
  });

  const parsed = consume(await response.text());
  assert(parsed.events).equals([
    { data: JSON.stringify(""), lastEventId: "", type: "message" },
    { data: JSON.stringify("hello"), lastEventId: "", type: "message" },
  ]);
});
