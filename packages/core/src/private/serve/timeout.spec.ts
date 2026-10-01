import { server_timeout } from "#serve/App";
import serve from "@rcompat/http/serve";
import test from "@rcompat/test";

const encode = (value: string) => new TextEncoder().encode(value);

async function fetch_when_ready(port: number) {
  const url = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      return await fetch(url);
    } catch {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }
  throw new Error("HTTP timeout test server did not start");
}

test.case("configured timeout governs a quiet SSE response", async assert => {
  const deno = "Deno" in globalThis;
  const bun = "Bun" in globalThis;
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const timeout = bun ? 1_000 : 100;
  const server = await serve(() => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encode(": open\n\n"));
    },
  }), {
    headers: { "Content-Type": "text/event-stream" },
  }), {
    host: "127.0.0.1",
    port,
    timeout: server_timeout("production", timeout),
  });

  try {
    const response = await fetch_when_ready(port);
    const reader = response.body!.getReader();
    await reader.read();
    const closed = reader.read().then(() => true, () => true);

    if (deno) {
      const state = await Promise.race([
        closed,
        new Promise<false>(resolve => setTimeout(() => resolve(false), 500)),
      ]);
      assert(state).false();
      await reader.cancel();
    } else {
      const deadline = bun ? 6_000 : 2_000;
      const state = await Promise.race([
        closed,
        new Promise<false>(resolve =>
          setTimeout(() => resolve(false), deadline)),
      ]);
      assert(state).true();
    }
  } finally {
    server.stop();
  }
});
