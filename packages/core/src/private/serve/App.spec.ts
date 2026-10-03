import type Asset from "#asset/Asset";
import {
  render_entrypoints,
  render_placeholders,
  server_timeout,
} from "#serve/App";
import test from "@rcompat/test";

const asset = (src: string, type: string, entrypoint?: string): Asset => ({
  code: "",
  entrypoint,
  group: "default",
  inline: false,
  integrity: "sha256-test",
  src,
  type,
});

test.case("entrypoint metadata wins over a same-named chunk", assert => {
  const rendered = render_entrypoints([
    asset("/css-AAAA.js", "js"),
    asset("/css-BBBB.css", "style", "css"),
  ], ["css"]);

  assert(rendered.css).equals('<link href="/css-BBBB.css" rel="stylesheet"/>');
});

test.case("server timeout respects mode and configuration", assert => {
  assert(server_timeout("production", 30_000)).equals(30_000);
  assert(server_timeout("production", undefined)).equals(undefined);
  assert(server_timeout("development", 30_000)).equals(0);
  assert(server_timeout("development", undefined)).equals(0);
});

test.case("placeholder values preserve percent text", assert => {
  const template = "<head>%meta%</head><body>%body%</body>";
  const rendered = render_placeholders(template, {
    body: "Save 10% today and 20% tomorrow",
    meta: "<title>50% faster, 20% smaller</title>",
  });

  assert(rendered).equals(
    "<head><title>50% faster, 20% smaller</title></head>"
      + "<body>Save 10% today and 20% tomorrow</body>",
  );
});

test.case("placeholder values are not recursively substituted", assert => {
  assert(render_placeholders("%first% %second%", {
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

  assert(render_placeholders(template, {})).equals(
    "\n<style>width: 100%</style>\n50% off\n% not a name %",
  );
});
