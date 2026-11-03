import frames from "#request/frames";
import test from "@rcompat/test";
import SourceMap from "@rcompat/source-map";

const map = new SourceMap({
  version: 3,
  sources: ["../routes/index.ts"],
  names: ["fail"],
  mappings: "AAAO,SAASA,GAAO,CACrB,MAAM,IAAI,MAAM,GAAG,CACrB,CACAA,EAAK",
});

const options = {
  generated: "/project/build/server.js",
  map,
  map_file: "/project/build/server.js.map",
  root: "/project",
};

for (const [runtime, frame] of [
  ["node", "    at fail (/project/build/server.js:1:20)"],
  ["bun", "      at fail (/project/build/server.js:1:20)"],
  ["deno", "    at fail (file:///project/build/server.js:1:20)"],
] as const) {
  test.case(`maps ${runtime} generated stack frames`, assert => {
    assert(frames.map_stack(`Error: private\n${frame}`, options)).equals([{
      file: "routes/index.ts",
      line: 2,
      column: 9,
      function: "fail",
    }]);
  });
}

test.case("uses mapped function names", assert => {
  const stack = [
    "Error: private",
    "    at generated (/project/build/server.js:1:10)",
  ].join("\n");
  assert(frames.map_stack(stack, options)).equals([{
    file: "routes/index.ts",
    line: 1,
    column: 17,
    function: "fail",
  }]);
});

test.case("retains only project-relative original frames", assert => {
  const stack = [
    "Error: private",
    "    at render (file:///project/views/page.svelte:12:8)",
    "    at framework (/deployment/node_modules/framework.js:1:2)",
  ].join("\n");

  assert(frames.map_stack(stack, { ...options, map: undefined })).equals([{
    file: "views/page.svelte",
    line: 12,
    column: 8,
    function: "render",
  }]);
});

test.case("reads natively mapped application namespaces", assert => {
  const stack = "Error: private\n    at get (primate-app:routes/index.ts:2:9)";

  assert(frames.map_stack(stack, { ...options, map: undefined })).equals([{
    file: "routes/index.ts",
    line: 2,
    column: 9,
    function: "get",
  }]);
});

test.case("reads stacks only from error-like values", assert => {
  assert(frames.error_stack({ stack: "Error: private" }))
    .equals("Error: private");
  assert(frames.error_stack({ stack: 1 })).equals(undefined);
  assert(frames.error_stack("private")).equals(undefined);
});
