import type Asset from "#asset/Asset";
import { render_entrypoints, server_timeout } from "#serve/App";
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
