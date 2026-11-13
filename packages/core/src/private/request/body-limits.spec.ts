import config from "#config/index";
import ServeApp from "#serve/App";
import type ServeInit from "#serve/Init";
import http from "@rcompat/http";
import test from "@rcompat/test";

async function app() {
  const routes: ServeInit["routes"] = [
    ["body-limit-text", {
      post: { handler: request => request.body.text(), options: {} },
    }],
    ["body-limit-upload", {
      post: {
        handler: async request => String((await request.body.blob()).size),
        options: {},
      },
    }],
    ["body-limit-override", {
      post: {
        handler: request => request.body.text(), options: { limit: 8 },
      },
    }],
    ["body-limit-lower", {
      post: {
        handler: async request => String((await request.body.blob()).size),
        options: { limit: 2 },
      },
    }],
  ];
  return new ServeApp("/body-limit-test/server.js", {
    facade: config({ http: { body: { limit: 4, uploadLimit: 8 } } }),
    assets: { client: {}, entrypoints: {}, imports: {}, static: {} },
    log: "error", migrations: [], mode: "testing", routes,
    target: "node", templates: {},
  }).init();
}

function init(body: BodyInit, mime = "text/plain"): RequestInit {
  return {
    body, duplex: "half", headers: { "content-type": mime }, method: "POST",
  } as RequestInit;
}

test.case("ServeApp applies global and route limits without a body schema",
  async assert => {
    const serving = await app();
    for (const [path, body, mime, status] of [
      ["text", "1234", "text/plain", 200],
      ["text", "12345", "text/plain", 413],
      ["upload", "12345678", "application/octet-stream", 200],
      ["upload", "123456789", "application/octet-stream", 413],
      ["override", "12345678", "text/plain", 200],
      ["override", "123456789", "text/plain", 413],
      ["lower", "123", "application/octet-stream", 413],
    ] as const) {
      const response = await serving.request(new Request(
        `http://localhost/body-limit-${path}`, init(body, mime)));
      assert(response.status).equals(status);
    }
  });

test.case("live chunked requests return 413 and leave the server usable",
  async assert => {
    const serving = await app();
    const port = 20_000 + Math.floor(Math.random() * 20_000);
    const server = await http.serve(request =>
      serving.request(request as Request), {
      host: "127.0.0.1", port,
    });
    const url = `http://127.0.0.1:${port}/body-limit-text`;
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const ready = await fetch(url, init("ok"));
          await ready.text();
          break;
        } catch (error) {
          if (attempt >= 50) throw error;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
      }
      let finish!: () => void;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("12345"));
          // Deliberately do not end the upload: 413 must not wait for EOF.
          finish = () => controller.close();
        },
      });
      const abort = new AbortController();
      const timeout = setTimeout(() => abort.abort(), 5_000);
      try {
        const response = await fetch(url, {
          ...init(stream), signal: abort.signal,
        });
        assert(response.status).equals(413);
        assert(await response.text()).includes("4 bytes");
      } finally {
        clearTimeout(timeout);
        // Fetch may already have cancelled its upload stream after the 413.
        try { finish(); } catch { /* The client stream is already closed. */ }
        abort.abort();
      }
      const next = await fetch(url, init("ok"));
      assert(next.status).equals(200);
      assert(await next.text()).equals("ok");
    } finally {
      server.stop();
    }
  });
