import App from "#App";
import { s_config } from "#app/Facade";
import config from "#config/index";
import E from "#errors";
import create from "#module/create";
import type { RequestError } from "#module/RequestError";
import handle from "#request/handle";
import { observed } from "#request/observed";
import parse from "#request/parse";
import RouteFailure from "#request/RouteFailure";
import route from "#request/route";
import fs from "@rcompat/fs";
import test from "@rcompat/test";

const request = () => parse(new Request("http://localhost/users/42"));

type FakeApp = {
  route_hooks: never[];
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
    path: "/users/[id]",
    request: request(),
    ...overrides,
  };
}

for (const phase of ["match", "handler", "layout", "render"] as const) {
  test.case(`observes ${phase} failures with route templates`, async assert => {
    const cause = new Error(phase);
    const events: RequestError[] = [];
    const app = fake(async () => {
      if (phase === "match") throw new RouteFailure(cause, "/users/[id]");
      if (phase === "handler") return matched({ handler: () => { throw cause; } });
      if (phase === "layout") {
        return matched({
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

test.case("observes error-handler failure and returns fallback", async assert => {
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

test.case("reports the original cause behind a rendering error", async assert => {
  const cause = { private: "original value" };
  const events: RequestError[] = [];
  const app = fake(async () => matched({
    handler: () => () => {
      throw observed(new Error("view context"), cause);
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

test.case("observer context reaches the error route", async assert => {
  const events: RequestError[] = [];
  let correlation: string | undefined;
  const app = fake(async () => matched({
    errors: [{
      handler: (request: ReturnType<typeof parse>) => {
        correlation = request.get<string>("incident");
        return new Response("safe", { status: 500 });
      },
      path: "/+error",
    }],
    handler: () => { throw new Error("private"); },
  }), events);
  app.observe_error = async event => {
    event.request.set("incident", "opaque-id");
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
    config({ modules: [] })[s_config],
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
    config({ modules: [] })[s_config],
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
