import App from "#App";
import facade_symbols from "#app/facade-symbols";
import config from "#config/index";
import E from "#errors";
import create from "#module/create";
import type { RequestError } from "#module/RequestError";
import type RequestHook from "#module/RequestHook";
import handle from "#request/handle";
import observed from "#request/observed";
import parse from "#request/parse";
import RouteFailure from "#request/RouteFailure";
import route from "#request/route";
import abort from "#response/abort";
import sse from "#response/sse";
import type ResponseFunction from "#response/ResponseFunction";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import p from "pema";

const request = (method = "GET") => parse(new Request(
  "http://localhost/users/42",
  { method },
));

type FakeApp = {
  route_hooks: RequestHook[];
  handle_hooks: ((request: ReturnType<typeof parse>) => Promise<Response>)[];
  route(request: ReturnType<typeof parse>): Promise<any>;
  error_route(): { handler: () => Response; path: string } | undefined;
  media(mime: string, init?: ResponseInit): ResponseInit;
  observe_error(error: RequestError): Promise<void>;
  respond(body: BodyInit, init?: ResponseInit): Response;
  log: { error(error: unknown): void; trace: any };
};

function fake(
  run_route: FakeApp["route"],
  events: RequestError[],
): FakeApp {
  return {
    route_hooks: [],
    handle_hooks: [],
    route: run_route,
    error_route: () => undefined,
    media: (mime, init = {}) => ({
      ...init,
      headers: { "Content-Type": mime, ...init.headers },
    }),
    observe_error: async error => { events.push(error); },
    respond: (body, init) => new Response(body, init),
    log: { error() { }, trace() { } },
  };
}

function matched(overrides: Record<string, unknown> = {}) {
  return {
    errors: [],
    handler: () => new Response("ok"),
    hooks: [],
    is_head: false,
    layouts: [],
    canonical: "/users/[id]",
    path: "/users/[id]",
    request: request(),
    ...overrides,
  };
}

function view_response(): ResponseFunction {
  return async (app, { layouts = [] }, route_request) => {
    for (const layout of layouts as ResponseFunction[]) {
      await layout(app, { as_layout: true }, route_request);
    }
    return new Response("view");
  };
}

for (const phase of ["match", "handler", "layout", "render"] as const) {
  test.case(`observes ${phase} failures with route templates`, async assert => {
    const cause = new Error(phase);
    const events: RequestError[] = [];
    const app = fake(async () => {
      if (phase === "match") throw new RouteFailure(cause, "/users/[id]");
      if (phase === "handler") {
        return matched({ handler: () => { throw cause; } });
      }
      if (phase === "layout") {
        return matched({
          handler: () => view_response(),
          layouts: [{ handler: () => { throw cause; }, path: "/+layout" }],
        });
      }
      return matched({ handler: () => () => { throw cause; } });
    }, events);

    const response = await route(app as any, request());

    assert(response.status).equals(500);
    assert(events.length).equals(1);
    assert(events[0].cause === cause).true();
    assert(events[0].phase).equals(phase);
    assert(events[0].route).equals("/users/[id]");
  });
}

test.case("observed errors report canonical routes", async assert => {
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    path: "Users/[UserID]",
    canonical: "/users/[userid]",
    handler: () => { throw new Error("failed"); },
  }), events);
  await route(app as any, request());
  assert(events[0].route).equals("/users/[userid]");
});

test.case("does not run layouts for plain responses", async assert => {
  let calls = 0;
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    layouts: [{
      handler: () => {
        calls++;
        return new Response("layout");
      },
      path: "/+layout",
    }],
  }), events);

  const response = await route(app as any, request());

  assert(await response.text()).equals("ok");
  assert(calls).equals(0);
  assert(events).equals([]);
});

test.case("runs layouts lazily for view responses", async assert => {
  let calls = 0;
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    handler: () => view_response(),
    layouts: [{
      handler: () => {
        calls++;
        return new Response("layout");
      },
      path: "/+layout",
    }],
  }), events);

  const response = await route(app as any, request());

  assert(await response.text()).equals("view");
  assert(calls).equals(1);
  assert(events).equals([]);
});

test.case("layout response failures remain render failures", async assert => {
  const cause = new Error("layout render");
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    handler: () => view_response(),
    layouts: [{
      handler: () => () => { throw cause; },
      path: "/+layout",
    }],
  }), events);

  const response = await route(app as any, request());

  assert(response.status).equals(500);
  assert(events.length).equals(1);
  assert(events[0].cause === cause).true();
  assert(events[0].phase).equals("render");
});

for (const phase of [
  "match",
  "hook",
  "handler",
  "layout",
  "render",
] as const) {
  test.case(`returns ${phase} aborts without observing them`, async assert => {
    const events: RequestError[] = [];
    let error_handled = false;
    let rendered = false;
    const stop = () => abort({
      body: `stopped during ${phase}`,
      headers: { "X-Abort-Phase": phase },
      status: 404,
    });
    const app = fake(async () => {
      if (phase === "match") {
        try {
          stop();
        } catch (cause) {
          throw new RouteFailure(cause, "/users/[id]");
        }
      }
      return matched({
        errors: [{
          handler: () => {
            error_handled = true;
            return new Response("unexpected", { status: 500 });
          },
          path: "/+error",
        }],
        handler: phase === "handler"
          ? stop
          : phase === "render"
            ? () => () => {
              rendered = true;
              stop();
            }
            : phase === "layout"
              ? () => view_response()
            : () => new Response("ok"),
        layouts: phase === "layout"
          ? [{ handler: stop, path: "/+layout" }]
          : [],
      });
    }, events);
    if (phase === "hook") app.route_hooks = [stop];

    const response = await route(app as any, request());

    assert(response.status).equals(404);
    assert(await response.text()).equals(`stopped during ${phase}`);
    assert(response.headers.get("x-abort-phase")).equals(phase);
    assert(rendered).equals(phase === "render");
    assert(error_handled).false();
    assert(events).equals([]);
  });
}

test.case("response abort accepts a native Response", async assert => {
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    handler: () => abort(new Response("gone", {
      headers: { "X-Native": "true" },
      status: 410,
    })),
  }), events);

  const response = await route(app as any, request());

  assert(response.status).equals(410);
  assert(await response.text()).equals("gone");
  assert(response.headers.get("x-native")).equals("true");
  assert(events).equals([]);
});

test.case("response abort suppresses bodies for HEAD", async assert => {
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    handler: () => abort({
      body: "missing",
      headers: { "Content-Length": "7" },
      status: 404,
    }),
    is_head: true,
  }), events);

  const response = await route(app as any, request("HEAD"));

  assert(response.status).equals(404);
  assert(await response.text()).equals("");
  assert(response.headers.get("content-length")).equals("7");
  assert(events).equals([]);
});

test.case("HEAD cancels handler and aborted native streaming responses",
  async assert => {
    for (const aborted of [false, true]) {
      let cancelled = 0;
      const original = new Response(new ReadableStream({
        cancel() { cancelled++; },
      }), {
        status: 202, statusText: "Accepted stream",
        headers: { "Content-Length": "7", "X-Stream": "kept" },
      });
      const app = fake(async () => matched({
        handler: () => aborted ? abort(original) : original,
        is_head: true,
      }), []);
      const response = await route(app as any, request("HEAD"));
      assert(response.body).equals(null);
      assert(response.status).equals(202);
      assert(response.statusText).equals("Accepted stream");
      assert(response.headers.get("content-length")).equals("7");
      assert(response.headers.get("x-stream")).equals("kept");
      assert(cancelled).equals(1);
    }
  });

test.case("repeated HEAD requests clean up SSE setup for every request",
  async assert => {
    let setups = 0;
    let cleanups = 0;
    const app = fake(async () => matched({
      handler: () => sse(() => {
        setups++;
        return () => { cleanups++; };
      }),
      is_head: true,
    }), []);
    for (let count = 0; count < 20; count++) {
      const response = await route(app as any, request("HEAD"));
      assert(response.status).equals(200);
      assert(response.body).equals(null);
    }
    assert(setups).equals(20);
    assert(cleanups).equals(20);
  });

test.case("GET streaming bodies are retained until their consumer cancels",
  async assert => {
    let cancelled = 0;
    const original = new Response(new ReadableStream({
      cancel() { cancelled++; },
    }));
    const app = fake(async () => matched({ handler: () => original }), []);
    const response = await route(app as any, request());
    assert(response === original).true();
    assert(cancelled).equals(0);
    await response.body!.cancel();
    assert(cancelled).equals(1);
  });

test.case("response abort escapes outer request hooks", async assert => {
  const events: RequestError[] = [];
  const app = fake(async () => matched(), events);
  app.handle_hooks = [async () => abort({ body: "early", status: 401 })];

  const response = await handle(app as any, request());

  assert(response.status).equals(401);
  assert(await response.text()).equals("early");
  assert(events).equals([]);
});

test.case(
  "response abort escapes error handlers without a second error",
  async assert => {
    const cause = new Error("unexpected handler failure");
    const events: RequestError[] = [];
    let logs = 0;
    const app = fake(async () => matched({
      errors: [{
        handler: () => abort({
          body: "handled",
          headers: { "Content-Length": "7" },
          status: 409,
        }),
        path: "/+error",
      }],
      handler: () => { throw cause; },
      is_head: true,
    }), events);
    app.log.error = () => { logs++; };

    const response = await route(app as any, request("HEAD"));

    assert(response.status).equals(409);
    assert(await response.text()).equals("");
    assert(response.headers.get("content-length")).equals("7");
    assert(events.length).equals(1);
    assert(events[0].cause === cause).true();
    assert(events[0].phase).equals("handler");
    assert(logs).equals(1);
  },
);

test.case("schema parse failures remain bad requests", async assert => {
  const events: RequestError[] = [];
  const app = fake(async () => {
    try {
      p.string.parse(42);
    } catch (cause) {
      throw new RouteFailure(cause, "/users/[id]");
    }
    return matched();
  }, events);

  const response = await route(app as any, request());

  assert(response.status).equals(400);
  assert(events).equals([]);
});

test.case("observes error-handler failure and returns fallback", async (
  assert,
) => {
  const handler_cause = new Error("handler");
  const error_cause = new Error("error route");
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    errors: [{
      handler: () => { throw error_cause; },
      path: "/+error",
    }],
    handler: () => { throw handler_cause; },
  }), events);

  const response = await route(app as any, request());

  assert(response.status).equals(500);
  assert(await response.text()).equals("");
  assert(response.headers.get("cache-control")).equals("no-cache");
  assert(events.map(event => event.phase)).equals(["handler", "error-handler"]);
  assert(events.map(event => event.cause)).equals([handler_cause, error_cause]);
  assert(events.map(event => event.route)).equals([
    "/users/[id]", "/users/[id]",
  ]);
});

test.case("reports the original cause behind a rendering error", async (
  assert,
) => {
  const cause = { private: "original value" };
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    handler: () => () => {
      throw observed.retain(new Error("view context"), cause);
    },
  }), events);

  await route(app as any, request());

  assert(events.length).equals(1);
  assert(events[0].cause === cause).true();
  assert(events[0].phase).equals("render");
});

test.case("does not observe expected request errors", async assert => {
  const events: RequestError[] = [];
  const mismatch = E.request_content_type_mismatch(
    "application/json",
    "text/plain",
  );
  const app = fake(async () => {
    throw new RouteFailure(mismatch, "/users/[id]");
  }, events);

  const response = await route(app as any, request());

  assert(response.status).equals(415);
  assert(events).equals([]);
});

test.case("body overflow returns 413 without an unexpected-error observation",
  async assert => {
    const events: RequestError[] = [];
    const app = fake(async () => matched({
      handler: () => { throw E.request_body_too_large(4); },
    }), events);
    const response = await route(app as any, request());
    assert(response.status).equals(413);
    assert(await response.json()).equals({
      error: "request body exceeds 4 bytes",
    });
    assert(response.headers.get("connection")).equals(null);
    assert(events).equals([]);
  });

test.case("body overflow in a handle hook also returns 413", async assert => {
  const events: RequestError[] = [];
  const app = fake(async () => matched(), events);
  app.handle_hooks = [async () => { throw E.request_body_too_large(8); }];
  const response = await handle(app as any, request());
  assert(response.status).equals(413);
  assert(events).equals([]);
});

test.case("observer context reaches the error route", async assert => {
  const events: RequestError[] = [];
  let correlation: string | undefined;
  const app = fake(async () => matched({
    errors: [{
      handler: (error_request: ReturnType<typeof parse>) => {
        correlation = error_request.get<string>("incident");
        return new Response("safe", { status: 500 });
      },
      path: "/+error",
    }],
    handler: () => { throw new Error("private"); },
  }), events);
  app.observe_error = async event => {
    event.request.context.set("incident", "opaque-id");
    events.push(event);
  };

  const response = await route(app as any, request());

  assert(await response.text()).equals("safe");
  assert(correlation).equals("opaque-id");
});

test.case("observes outer handle failures", async assert => {
  const cause = new Error("handle");
  const events: RequestError[] = [];
  const app = fake(async () => matched(), events);
  app.handle_hooks = [async () => { throw cause; }];

  const response = await handle(app as any, request());

  assert(response.status).equals(500);
  assert(events.length).equals(1);
  assert(events[0].cause === cause).true();
  assert(events[0].phase).equals("handle");
  assert(events[0].route).equals(undefined);
});

test.case("classifies error-route lookup failures", async assert => {
  const cause = new Error("handle");
  const error_cause = new Error("error lookup");
  const events: RequestError[] = [];
  const app = fake(async () => matched(), events);
  app.handle_hooks = [async () => { throw cause; }];
  app.error_route = () => { throw error_cause; };

  const response = await handle(app as any, request());

  assert(response.status).equals(500);
  assert(events.map(event => event.phase)).equals(["handle", "error-handler"]);
  assert(events.map(event => event.cause)).equals([cause, error_cause]);
});

test.case("observer failures do not stop later observers", async assert => {
  const seen: RequestError[] = [];
  const module = create({
    name: "error-observers",
    setup({ onError }) {
      onError(() => { throw new Error("observer"); });
      onError(error => { seen.push(error); });
    },
  });
  const app = new App(
    fs.ref("/test/project"),
    config({ modules: [] })[facade_symbols.config],
    { mode: "testing", target: "node", outdir: "build", log: "warn" },
  );
  app.module(module);
  const serving = fake(async () => matched({
    handler: () => { throw new Error("original"); },
  }), []);
  serving.observe_error = app.observe_error.bind(app);

  const response = await route(serving as any, request());

  assert(response.status).equals(500);
  assert(seen.length).equals(1);
  assert(seen[0].phase).equals("handler");
});

test.case("hostile stacks cannot replace error responses", async assert => {
  const cause = Object.defineProperty({}, "stack", {
    get() {
      throw new Error("stack getter escaped");
    },
  });
  const seen: RequestError[] = [];
  const module = create({
    name: "hostile-error-observer",
    setup({ onError }) {
      onError(error => { seen.push(error); });
    },
  });
  const app = new App(
    fs.ref("/test/project"),
    config({ modules: [] })[facade_symbols.config],
    { mode: "testing", target: "node", outdir: "build", log: "warn" },
  );
  app.module(module);
  const serving = fake(async () => matched({
    handler: () => { throw cause; },
  }), []);
  serving.observe_error = app.observe_error.bind(app);

  const response = await route(serving as any, request());

  assert(response.status).equals(500);
  assert(await response.text()).equals("");
  assert(seen.length).equals(1);
  assert(seen[0].cause === cause).true();
  assert(seen[0].frames).equals([]);
  assert(seen[0].phase).equals("handler");
});
