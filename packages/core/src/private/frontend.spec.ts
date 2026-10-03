import frontend, { frontend_ssr } from "#frontend";
import type { Loader } from "#build/Loader";
import create from "#module/create";
import type Mode from "#Mode";
import parse from "#request/parse";
import type ViewResponse from "#client/ViewResponse";
import test from "@rcompat/test";

test.case("frontend SSR defaults by mode and client support", assert => {
  assert(frontend_ssr(undefined, "development", true, true)).false();
  assert(frontend_ssr(undefined, "development", true, false)).true();
  assert(frontend_ssr(undefined, "development", false, true)).true();
  assert(frontend_ssr(undefined, "production", true, true)).true();
});

test.case("explicit frontend SSR overrides mode defaults", assert => {
  assert(frontend_ssr(true, "development", true, true)).true();
  assert(frontend_ssr(false, "development", false, false)).false();
  assert(frontend_ssr(false, "production", true, true)).false();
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
    build: { id: "test" },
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
