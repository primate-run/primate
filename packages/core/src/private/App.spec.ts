import facade_symbols from "#app/facade-symbols";
import BuildApp from "#build/App";
import config from "#config/index";
import type { Code } from "#errors";
import fs from "@rcompat/fs";
import type { Asserter } from "@rcompat/test";
import test from "@rcompat/test";

const root = fs.ref("/test/project");
const test_config = config({ modules: [] })[facade_symbols.config];

async function throws(assert: Asserter, code: Code, fn: () => any) {
  try {
    await fn();
    assert(false).true();
  } catch (error) {
    assert((error as any).code).equals(code);
  }
}

class TestApp extends BuildApp {
  constructor() {
    super(root, test_config, {
      mode: "testing",
      target: "node",
      outdir: "build",
      log: "warn",
    });
    this.register("angular", {
      type: "frontend",
      extensions: [".component.ts"],
      client: true,
      onLoad: () => "",
    });
    this.register("vue", {
      type: "frontend",
      extensions: [".vue"],
      client: true,
      onLoad: () => "",
    });
    this.register("svelte", {
      type: "frontend",
      extensions: [".svelte"],
      client: true,
      onLoad: () => "",
    });
  }
}

/*test.case("constructor: throws on reserved directory", async assert => {
  await throws(assert, Code.app_reserved_directory, () => {
    new TestApp("routes");
  });
});*/

test.case("basename - routes with brackets", assert => {
  const app = new TestApp();
  const file = root.join("routes/repo/[...path].ts");
  const directory = root.join("routes");

  const result = app.basename(file, directory);

  assert(result).equals("repo/[...path]");
});

test.case("basename - routes with double brackets", assert => {
  const app = new TestApp();
  const file = root.join("routes/post/[[id]].ts");
  const directory = root.join("routes");

  const result = app.basename(file, directory);

  assert(result).equals("post/[[id]]");
});

test.case("basename - routes simple", assert => {
  const app = new TestApp();
  const file = root.join("routes/index.ts");
  const directory = root.join("routes");

  const result = app.basename(file, directory);

  assert(result).equals("index");
});

test.case("basename - component with compound extension", assert => {
  const app = new TestApp();
  const file = root.join("components/Link.component.ts");
  const directory = root.join("components");

  const result = app.basename(file, directory);

  assert(result).equals("Link");
});

test.case("basename - component in subdirectory", assert => {
  const app = new TestApp();
  const file = root.join("components/ui/Button.component.ts");
  const directory = root.join("components");

  const result = app.basename(file, directory);

  assert(result).equals("ui/Button");
});

test.case("basename - vue component", assert => {
  const app = new TestApp();
  const file = root.join("components/Card.vue");
  const directory = root.join("components");

  const result = app.basename(file, directory);

  assert(result).equals("Card");
});

test.case("basename - svelte component", assert => {
  const app = new TestApp();
  const file = root.join("components/Header.svelte");
  const directory = root.join("components");

  const result = app.basename(file, directory);

  assert(result).equals("Header");
});

test.case("basename - store with simple extension", assert => {
  const app = new TestApp();
  const file = root.join("stores/Counter.ts");
  const directory = root.join("stores");

  const result = app.basename(file, directory);

  assert(result).equals("Counter");
});

test.case("basename - store in subdirectory", assert => {
  const app = new TestApp();
  const file = root.join("stores/user/Profile.ts");
  const directory = root.join("stores");

  const result = app.basename(file, directory);

  assert(result).equals("user/Profile");
});

test.case("basename - js file fallback", assert => {
  const app = new TestApp();
  const file = root.join("hooks/useData.js");
  const directory = root.join("hooks");

  const result = app.basename(file, directory);

  assert(result).equals("useData");
});

test.case("basename - unregistered extension uses fallback", assert => {
  const app = new TestApp();
  const file = root.join("components/Custom.xyz");
  const directory = root.join("components");

  const result = app.basename(file, directory);

  assert(result).equals("Custom");
});

test.case("sidecar - accepts a portable relative destination", assert => {
  const app = new TestApp();
  const source = root.join("node_modules/runtime/runtime.entry.mjs");
  const destination = "node_modules/runtime/runtime.entry.mjs";
  app.sidecar({ source, destination });

  assert(app.sidecars).equals([{ source, destination }]);
});

test.case("sidecar - preserves declaration order", assert => {
  const app = new TestApp();
  app.sidecar({ source: root.join("a.mjs"), destination: "vendor/a.mjs" });
  app.sidecar({ source: root.join("b.mjs"), destination: "shared/b.mjs" });

  assert(app.sidecars.map(sidecar => sidecar.destination))
    .equals(["vendor/a.mjs", "shared/b.mjs"]);
});

test.case("sidecar - deduplicates an identical redeclaration", assert => {
  const app = new TestApp();
  const sidecar = { source: root.join("a.mjs"), destination: "vendor/a.mjs" };
  app.sidecar(sidecar);
  app.sidecar(sidecar);

  assert(app.sidecars).equals([sidecar]);
});

test.case("sidecar - rejects destinations escaping the distribution root",
  async assert => {
  const app = new TestApp();
  const source = root.join("a.mjs");
  for (const destination of ["../outside", "/etc/binary", "C:/vendor",
    "vendor\\windows", ".hidden/entry", "", "."]) {
    await throws(assert, "build_sidecar_destination_invalid",
      () => app.sidecar({ source, destination }));
  }
  assert(app.sidecars).equals([]);
});

test.case("sidecar - rejects conflicting redeclarations", async assert => {
  const app = new TestApp();
  const destination = "vendor/entry.mjs";
  app.sidecar({ source: root.join("first.mjs"), destination });

  await throws(assert, "build_sidecar_conflict", () =>
    app.sidecar({ source: root.join("second.mjs"), destination }));
  assert(app.sidecars.length).equals(1);
  assert(app.sidecars[0].source).equals(root.join("first.mjs"));
});
