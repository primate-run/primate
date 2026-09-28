import route from "#route.client";
import test from "@rcompat/test";
import p from "pema";

type Arguments = {
  path?: { id: string };
  query?: Record<string, string> | URLSearchParams;
  signal?: AbortSignal;
};

type Client = {
  get(args?: Arguments): Promise<Response>;
};

const connect = () => (route({
  get: route.with({ path: p({ id: p.string }) }, () => null),
}) as unknown as { connect(path: string): Client }).connect("/items/[id]");

test.case("client route sends path, query and signal", async assert => {
  const original = globalThis.fetch;
  let input: RequestInfo | URL | undefined;
  let init: RequestInit | undefined;
  globalThis.fetch = async (next_input, next_init) => {
    input = next_input;
    init = next_init;
    return new Response();
  };

  try {
    const controller = new AbortController();
    await connect().get({
      path: { id: "a/b" },
      query: { q: "hello world", tag: "a&b" },
      signal: controller.signal,
    });

    assert(input).equals("/items/a%2Fb?q=hello+world&tag=a%26b");
    assert(init?.method).equals("GET");
    assert(init?.signal).equals(controller.signal);
  } finally {
    globalThis.fetch = original;
  }
});

test.case("client route preserves URLSearchParams entries", async assert => {
  const original = globalThis.fetch;
  let input: RequestInfo | URL | undefined;
  globalThis.fetch = async next => {
    input = next;
    return new Response();
  };

  try {
    const query = new URLSearchParams();
    query.append("tag", "a");
    query.append("tag", "b");
    await connect().get({ path: { id: "1" }, query });

    assert(input).equals("/items/1?tag=a&tag=b");
  } finally {
    globalThis.fetch = original;
  }
});
