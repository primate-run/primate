import client_metadata from "#build/client/metadata";
import test from "@rcompat/test";
import type { Metafile } from "esbuild";

test.case("records entrypoint CSS and internal output imports", assert => {
  const outputs = {
    "out/app-AAAA.js": {
      bytes: 1,
      entryPoint: "app:client",
      exports: [],
      inputs: {},
      imports: [
        { kind: "import-statement", path: "out/chunk-CCCC.js" },
        { kind: "dynamic-import", path: "out/lazy-DDDD.js" },
        { external: true, kind: "import-statement", path: "external" },
      ],
      cssBundle: "out/app-AAAA.css",
    },
    "out/app-AAAA.css": { bytes: 1, exports: [], inputs: {}, imports: [] },
    "out/group-test-BBBB.js": {
      bytes: 1,
      entryPoint: "app:route-group/test",
      exports: [],
      inputs: {},
      imports: [{ kind: "import-statement", path: "out/chunk-CCCC.js" }],
      cssBundle: "out/group-test-BBBB.css",
    },
    "out/group-test-BBBB.css": {
      bytes: 1,
      exports: [],
      inputs: {},
      imports: [],
    },
    "out/chunk-CCCC.js": {
      bytes: 1,
      exports: [],
      inputs: {},
      imports: [],
    },
    "out/lazy-DDDD.js": {
      bytes: 1,
      entryPoint: "app:lazy",
      exports: [],
      inputs: {},
      imports: [],
    },
  } satisfies Metafile["outputs"];

  const metadata = client_metadata(
    outputs,
    output => output.replace("out", ""),
  );

  assert(metadata.entrypoints).equals({
    "/app-AAAA.css": "app",
    "/app-AAAA.js": "app",
    "/group-test-BBBB.css": "group-test",
    "/group-test-BBBB.js": "group-test",
    "/lazy-DDDD.js": "lazy",
  });
  assert(metadata.imports["/app-AAAA.js"]).equals(["/chunk-CCCC.js"]);
  assert(metadata.imports["/group-test-BBBB.js"]).equals(["/chunk-CCCC.js"]);
});

test.case("preserves hexadecimal development entrypoint names", assert => {
  const outputs = {
    "out/group-28646f637329.js": {
      bytes: 1,
      entryPoint: "app:route-group/(docs)",
      exports: [],
      inputs: {},
      imports: [],
      cssBundle: "out/group-28646f637329.css",
    },
    "out/group-28646f637329.css": {
      bytes: 1,
      exports: [],
      inputs: {},
      imports: [],
    },
  } satisfies Metafile["outputs"];

  const metadata = client_metadata(
    outputs,
    output => output.replace("out", ""),
    false,
  );

  assert(metadata.entrypoints).equals({
    "/group-28646f637329.css": "group-28646f637329",
    "/group-28646f637329.js": "group-28646f637329",
  });
});
