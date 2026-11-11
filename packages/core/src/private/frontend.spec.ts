import frontend from "#frontend";
import logger from "#logger";
import type { Loader } from "#build/Loader";
import read_deferred from "#client/deferred";
import defer from "#response/defer";
import create from "#module/create";
import type Mode from "#Mode";
import parse from "#request/parse";
import type ViewResponse from "#client/ViewResponse";
import test from "@rcompat/test";

test.case("frontend SSR defaults by mode and client support", assert => {
  assert(frontend.ssr(undefined, "development", true, true)).false();
  assert(frontend.ssr(undefined, "development", true, false)).true();
  assert(frontend.ssr(undefined, "development", false, true)).true();
  assert(frontend.ssr(undefined, "production", true, true)).true();
});

test.case("explicit frontend SSR overrides mode defaults", assert => {
  assert(frontend.ssr(true, "development", true, true)).true();
  assert(frontend.ssr(false, "development", false, false)).false();
  assert(frontend.ssr(false, "production", true, true)).false();
});

type Options = { csr?: boolean; ssr?: boolean };

async function compile(options: Options | undefined, mode: Mode) {
  let loader: Loader<"frontend"> | undefined;
  const module = frontend({
    name: "test",
    extensions: [".test"],
    layouts: false,
    client: true,
    compile: {
      server: async text => `compiled:${text}`,
    },
  });
  const hook = create(module(options)).hooks.build[0]!;
  await hook({
    mode,
    register(_name: string, value: Loader<"frontend">) {
      loader = value;
    },
  } as never);

  return await loader!.onLoad({ text: async () => "view" } as never, {
    build: { generation: 1, id: "test" },
  });
}

test.case("frontend compiles explicit development SSR", async assert => {
  assert(await compile(undefined, "development")).equals("");
  assert(await compile({ csr: false }, "development")).equals("compiled:view");
  assert(await compile({ ssr: true }, "development")).equals("compiled:view");
  assert(await compile({ ssr: false }, "production")).equals("");
  assert(await compile(undefined, "production")).equals("compiled:view");
});

test.case("CSR-disabled development returns server HTML", async assert => {
  let view_response: ViewResponse | undefined;
  const module = frontend({
    name: "test",
    extensions: [".test"],
    layouts: false,
    client: true,
  })({ csr: false });
  const hooks = create(module).hooks;
  const app = {
    mode: "development",
    views: new Map([["Page.test", () => "<main>server HTML</main>"]]),
    client_partitions: { resolve: () => ({ name: "default" }) },
    client_assets: () => [],
    frontend(_extension: string, response: ViewResponse) {
      view_response = response;
    },
    view: ({ body }: { body: string }) => new Response(body),
  };
  await hooks.init[0]!(app as never);
  await hooks.serve[0]!(app as never);

  const request = parse(new Request("http://localhost/page"));
  const response = await view_response!("Page.test")(app as never, {}, request);

  assert(await (response as Response).text())
    .equals("<main>server HTML</main>");
});

test.case("CSR navigation streams deferred props", async assert => {
  let view_response: ViewResponse | undefined;
  let resolve!: (value: number) => void;
  const later = new Promise<number>(done => resolve = done);
  const module = frontend({
    name: "test",
    extensions: [".test"],
    layouts: false,
    client: true,
  })({ ssr: false });
  const hooks = create(module).hooks;
  const app = {
    mode: "production",
    body_length: () => 0,
    client_partitions: { resolve: () => ({ name: "default" }) },
    client_assets: () => [],
    frontend(_extension: string, response: ViewResponse) {
      view_response = response;
    },
    headers: () => ({}),
  };
  await hooks.init[0]!(app as never);
  await hooks.serve[0]!(app as never);

  const request = parse(new Request("http://localhost/page", {
    headers: { Accept: "application/json" },
  }));
  request.context.set("i18n", { locale: "de-DE" });
  const headers: [string, string][] = [
    ["Set-Cookie", "first=one; Path=/"],
    ["Set-Cookie", "second=two; Path=/"],
  ];
  const { immediate, deprecations } = await logger.scope(async () => {
    const log = logger();
    const response = await view_response!("Page.test", {}, { headers })(
      app as never,
      {},
      request,
    ) as Response;
    return { immediate: response, deprecations: log.deprecations };
  });
  assert(deprecations).equals([]);
  const client = await immediate.clone().json();
  assert(client.modules.i18n.locale).equals("de-DE");
  assert(immediate.headers.get("content-type")).equals("application/json");
  assert(immediate.headers.getSetCookie()).equals([
    "first=one; Path=/",
    "second=two; Path=/",
  ]);

  const render = view_response!("Page.test", {
    immediate: 1,
    later: defer(later),
  }, { headers });
  const response = await render(app as never, {}, request) as Response;
  const page = await read_deferred(response);
  const props = page.props as Record<string, unknown>;

  assert(response.headers.get("content-type")).equals("application/x-ndjson");
  assert(response.headers.getSetCookie()).equals([
    "first=one; Path=/",
    "second=two; Path=/",
  ]);
  assert(props.immediate).equals(1);
  resolve(2);
  assert(await props.later as number).equals(2);
});

test.case("SSR resolves deferred props before rendering", async assert => {
  let view_response: ViewResponse | undefined;
  let rendered: Record<string, unknown> | undefined;
  let resolve!: (value: number) => void;
  const later = new Promise<number>(done => resolve = done);
  const module = frontend({
    name: "test",
    extensions: [".test"],
    layouts: false,
    client: false,
  })();
  const hooks = create(module).hooks;
  const app = {
    mode: "production",
    views: new Map([["Page.test", (props: Record<string, unknown>) => {
      rendered = props;
      return "<main>ready</main>";
    }]]),
    client_partitions: { resolve: () => ({ name: "default" }) },
    client_assets: () => [],
    frontend(_extension: string, response: ViewResponse) {
      view_response = response;
    },
    view: ({ body }: { body: string }) => new Response(body),
  };
  await hooks.init[0]!(app as never);
  await hooks.serve[0]!(app as never);

  const request = parse(new Request("http://localhost/page"));
  const render = view_response!("Page.test", { later: defer(later) });
  const response = render(app as never, {}, request) as Promise<Response>;
  await Promise.resolve();
  assert(rendered).undefined();
  resolve(2);

  assert(await (await response).text()).equals("<main>ready</main>");
  assert(rendered).equals({ later: 2 });
});

test.case("observes rejection during unrelated layout load", async assert => {
  let view_response: ViewResponse | undefined;
  const source = new Promise<number>((_resolve, reject) => {
    setTimeout(() => reject(new TypeError("deferred request failed")), 0);
  });
  const later = defer(source);
  let unhandled = 0;
  const on_unhandled = (_reason: unknown, promise: Promise<unknown>) => {
    if (promise === later) unhandled++;
  };
  process.on("unhandledRejection", on_unhandled);

  try {
    const module = frontend({
      name: "test",
      extensions: [".test"],
      layouts: true,
      client: true,
    })({ ssr: false });
    const hooks = create(module).hooks;
    const app = {
      mode: "production",
      client_partitions: { resolve: () => ({ name: "default" }) },
      client_assets: () => [],
      frontend(_extension: string, response: ViewResponse) {
        view_response = response;
      },
      headers: () => ({}),
    };
    await hooks.init[0]!(app as never);
    await hooks.serve[0]!(app as never);

    const request = parse(new Request("http://localhost/page", {
      headers: { Accept: "application/json" },
    }));
    const render = view_response!("Page.test", { later });
    const response = await render(app as never, {
      layouts: [async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
        return { name: "layout", props: {}, view: null };
      }],
    }, request) as Response;
    const page = await read_deferred(response);
    const props = page.props as Record<string, unknown>[];
    const value = props[1]!
      .later as Promise<number>;

    try {
      await value;
      assert().fail("deferred prop should reject");
    } catch (error) {
      assert((error as Error).name).equals("TypeError");
      assert((error as Error).message).equals("deferred request failed");
    }
    await new Promise(resolve => setTimeout(resolve, 0));
    assert(unhandled).equals(0);
  } finally {
    process.off("unhandledRejection", on_unhandled);
  }
});
