import type Asset from "#asset/Asset";
import serve_helpers from "#serve/helpers";
import test from "@rcompat/test";

const asset = (src: string, type: string, entrypoint?: string): Asset => ({
  code: "",
  entrypoint,
  partition: "default",
  inline: false,
  integrity: "sha256-test",
  src,
  type,
});

test.case("entrypoint metadata wins over a same-named chunk", assert => {
  const rendered = serve_helpers.render_entrypoints([
    asset("/css-AAAA.js", "js"),
    asset("/css-BBBB.css", "style", "css"),
  ], ["css"]);

  assert(rendered.css).equals('<link href="/css-BBBB.css" rel="stylesheet"/>');
});

test.case("modulepreloads flatten transitive entrypoint imports", assert => {
  const rendered = serve_helpers.render_modulepreloads([
    asset("/app-AAAA.js", "js", "app"),
    asset("/chunk-BBBB.js", "js"),
    asset("/chunk-CCCC.js", "js"),
    asset("/group-test-DDDD.js", "js", "group-test"),
    asset("/chunk-EEEE.css", "style"),
  ], {
    "/app-AAAA.js": ["/chunk-BBBB.js", "/chunk-CCCC.js"],
    "/chunk-BBBB.js": ["/chunk-CCCC.js", "/chunk-EEEE.css"],
    "/chunk-CCCC.js": [],
  }, ["/app-AAAA.js"]);

  assert(rendered).equals([
    '<link href="/chunk-BBBB.js" integrity="sha256-test" rel="modulepreload"/>',
    '<link href="/chunk-CCCC.js" integrity="sha256-test" rel="modulepreload"/>',
  ].join("\n"));
  assert(rendered.includes("group-test")).false();
  assert(rendered.includes(".css")).false();
});

test.case("hydration excludes unrelated chunks without a group", assert => {
  const assets = [
    asset("/server-stamp.js", "js"),
    asset("/chunk-AAAA.js", "js"),
    asset("/global-BBBB.css", "style"),
    asset("/app-CCCC.css", "style", "app"),
    asset("/app-DDDD.js", "js", "app"),
    asset("/group-account-EEEE.css", "style", "group-account"),
    asset("/group-account-FFFF.js", "js", "group-account"),
    asset("/custom-GGGG.js", "js", "custom"),
    { ...asset("/admin/app-HHHH.js", "js", "app"), partition: "admin" },
  ];
  const entrypoints = new Set(["custom"]);

  assert(serve_helpers.select_client_assets(
    assets,
    "default",
    undefined,
    entrypoints,
  )
    .map(candidate => candidate.src)).equals([
      "/global-BBBB.css",
      "/app-CCCC.css",
      "/app-DDDD.js",
      "/custom-GGGG.js",
    ]);
  assert(serve_helpers.select_client_assets(
    assets,
    "default",
    "group-account",
    entrypoints,
  ).map(candidate => candidate.src)).equals([
    "/global-BBBB.css",
    "/app-CCCC.css",
    "/app-DDDD.js",
    "/group-account-EEEE.css",
    "/group-account-FFFF.js",
    "/custom-GGGG.js",
  ]);
});

test.case("server timeout respects mode and configuration", assert => {
  const timeout = { inactivity: 30_000, request: 300_000 };
  assert(serve_helpers.server_timeout("production", timeout)).equals(timeout);
  assert(serve_helpers.server_timeout("production", undefined))
    .equals(undefined);
  assert(serve_helpers.server_timeout("development", timeout, "node")).equals({
    inactivity: 0,
    request: 300_000,
  });
  assert(serve_helpers.server_timeout("development", undefined, "bun")).equals({
    inactivity: 0,
  });
  assert(serve_helpers.server_timeout("development", timeout, "deno"))
    .equals(timeout);
  assert(serve_helpers.server_timeout("development", undefined, "deno"))
    .equals(undefined);
});

test.case("placeholder values preserve percent text", assert => {
  const template = "<head>%meta%</head><body>%body%</body>";
  const rendered = serve_helpers.render_placeholders(template, {
    body: "Save 10% today and 20% tomorrow",
    meta: "<title>50% faster, 20% smaller</title>",
  });

  assert(rendered).equals(
    "<head><title>50% faster, 20% smaller</title></head>"
      + "<body>Save 10% today and 20% tomorrow</body>",
  );
});

test.case("placeholder values are not recursively substituted", assert => {
  assert(serve_helpers.render_placeholders("%first% %second%", {
    first: "%second%",
    second: "resolved",
  })).equals("%second% resolved");
});

test.case("only named unused placeholders are removed", assert => {
  const template = [
    "%unused%",
    "<style>width: 100%</style>",
    "50% off",
    "% not a name %",
  ].join("\n");

  assert(serve_helpers.render_placeholders(template, {})).equals(
    "\n<style>width: 100%</style>\n50% off\n% not a name %",
  );
});

test.case("special routes fall back to GET handlers", assert => {
  const get = () => new Response("get");
  const post = () => new Response("post");

  const routes = {
    get: { handler: get, options: {} },
    post: { handler: post, options: {} },
  };

  assert(serve_helpers.special_handler({ get: routes.get }, "post") === get)
    .true();
  assert(serve_helpers.special_handler(routes, "post") === post).true();
  assert(serve_helpers.special_handler({ post: routes.post }, "put"))
    .equals(undefined);
});
