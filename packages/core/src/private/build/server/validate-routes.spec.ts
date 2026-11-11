import type BuildApp from "#build/App";
import build from "#build/index";
import validate_routes from "#build/server/validate-routes";
import io from "@rcompat/io";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";
import type { PluginBuild } from "esbuild";

const core = await runtime.projectRoot(import.meta.dirname);
const fixture = core.join("test/fixtures/validate-routes");
const output = fixture.join("build");
const route_file = fixture.join("routes/index.js");
const typescript_route = fixture.join("routes/index.ts");
const config_file = fixture.join("config/app.js");
const helper_file = fixture.join("lib/options.js");
const node_modules = fixture.join("node_modules");

async function link_packages() {
  const scope = node_modules.join("@primate");
  const packages = core.directory;
  await scope.createDirectory();
  for (const [link, target] of [
    [node_modules.join("primate"), packages.join("primate")],
    [node_modules.join("pema"), packages.join("pema")],
    [scope.join("core"), packages.join("core")],
  ]) {
    if (!await link.exists()) {
      await link.createLink(target, { targetType: "directory" });
    }
  }
  await config_file.directory.createDirectory();
  await config_file.write(`import config from "primate/app";
    import fs from "@rcompat/fs";
    export default config({
      conditions: ["@primate/source"],
      modules: [{
        name: "startup-sentinel",
        setup({ onServe }) {
          onServe(async () => {
            await fs.ref(${JSON.stringify(fixture.join("server-started").path)})
              .write("started");
          });
        },
      }],
    });`);
}

async function clean() {
  if (await output.exists()) await output.remove();
  if (await route_file.exists()) await route_file.remove();
  if (await typescript_route.exists()) await typescript_route.remove();
  if (await helper_file.exists()) await helper_file.remove();
}

test.ended(async () => {
  await clean();
  if (await config_file.exists()) await config_file.remove();
  const startup = fixture.join("server-started");
  if (await startup.exists()) await startup.remove();
  if (await node_modules.exists()) await node_modules.remove();
});

function declaration(content_type: boolean, top_level = "") {
  const type = content_type ? 'contentType: "application/json",' : "";
  return `import p from "pema";
    import route from "primate/route";
    ${top_level}
    const base = { body: p({ message: p.string }) };
    const options = { ...base, ...(() => ({ ${type} }))() };
    export default route({
      post: route.with(options, () => {
        throw new Error("handler must not run during validation");
      }),
    });`;
}

test.case("production validates declarations but never starts the server",
  async assert => {
    await link_packages();
    await clean();
    const sentinel = fixture.join("started");
    const startup_sentinel = fixture.join("server-started");
    if (await sentinel.exists()) await sentinel.remove();
    if (await startup_sentinel.exists()) await startup_sentinel.remove();
    const startup = `import fs from "@rcompat/fs";
      const sentinel = fs.ref(${JSON.stringify(sentinel.path)});
      await sentinel.write((await sentinel.exists()
        ? await sentinel.text() : "") + "evaluated\\n");`;

    try {
      await route_file.directory.createDirectory();
      await route_file.write(declaration(false,
        `${startup}\nsetInterval(() => {}, 1000);`));
      let failed = false;
      try {
        await build(fixture, { mode: "production" });
      } catch (error) {
        failed = true;
        assert(String(error).includes(
          "body schema requires contentType to be set")).true();
      }
      assert(failed).true();
      assert(await sentinel.exists()).true();
      assert((await sentinel.text()).trim().split("\n").length).equals(1);
      assert(await startup_sentinel.exists()).false();
      assert((await output.join("build.json").text()).trim()).equals("{}");
      assert(await output.join(".primate-validate-routes.js").exists())
        .false();

      await route_file.write(declaration(true, startup));
      await build(fixture, { mode: "production" });
      assert((await sentinel.text()).trim().split("\n").length).equals(2);
      assert(await startup_sentinel.exists()).false();
      assert(await output.join("server.js").exists()).true();
      assert(await output.join("migrate.js").exists()).true();
      assert(await output.join(".primate-validate-routes.js").exists())
        .false();
      const manifest = JSON.parse(await output.join("build.json").text());
      assert(is.string(manifest.version)).true();
      assert((await output.files({ recursive: true })).some(file =>
        file.name.includes("validate-routes"))).false();
      for (const target of ["bun", "deno"]) {
        await build(fixture, { mode: "production", target });
        assert(await startup_sentinel.exists()).false();
        assert(await output.join(".primate-validate-routes.js").exists())
          .false();
      }
    } finally {
      if (await sentinel.exists()) await sentinel.remove();
      if (await startup_sentinel.exists()) await startup_sentinel.remove();
    }
  });

test.case("production rejects hooks exported from ordinary route files",
  async assert => {
    await link_packages();
    await clean();
    await typescript_route.directory.createDirectory();
    await typescript_route.write(`import route from "primate/route";
      export default route.hook((request, next) => next(request));`);
    try {
      let failed = false;
      try {
        await build(fixture, { mode: "production" });
      } catch (error) {
        failed = true;
        assert(String(error).includes(
          "hook functions may only be used inside +hook files")).true();
      }
      assert(failed).true();
    } finally {
      await clean();
    }
  });

test.case("development reports the same invalid route declaration",
  async assert => {
    if (runtime.name !== "node") return;
    await link_packages();
    await clean();
    try {
      await route_file.directory.createDirectory();
      await route_file.write(declaration(false));
      const script = `import build from "@primate/core/build";
        import runtime from "@rcompat/runtime";
        await build(runtime.cwd(), { mode: "development" });`;
      const startup = fixture.join("server-started");
      if (await startup.exists()) await startup.remove();
      const child = io.spawn(runtime.bin, [
        "--conditions=@primate/source",
        "--input-type=module", "--eval", script,
      ], {
        cwd: fixture.path,
        timeout: 10_000,
      });
      let diagnostic = "";
      let stopped = false;
      const collect = (stream: ReadableStream<Uint8Array>) =>
        stream.pipeTo(new WritableStream({
          write(bytes) {
            diagnostic += new TextDecoder().decode(bytes);
            if (!stopped && diagnostic.includes(
              "body schema requires contentType to be set")) {
              stopped = true;
              child.kill("SIGTERM");
            }
          },
        }));
      const [status] = await Promise.all([
        child.status,
        collect(child.stderr),
        collect(child.stdout),
      ]);
      assert(status.success).false();
      assert(status.timedOut).false();
      assert(diagnostic.includes(
        "body schema requires contentType to be set")).true();
      assert(await startup.exists()).false();
      assert(await output.join(".primate-validate-routes.js").exists())
        .false();
    } finally {
      await clean();
      const startup = fixture.join("server-started");
      if (await startup.exists()) await startup.remove();
    }
  });

test.case("TypeScript declarations evaluate imported option helpers",
  async assert => {
    await link_packages();
    await clean();
    const route_source = `import route from "primate/route";
      import options from "../lib/options.js";
      export default route({
        post: route.with({ ...options }, () => "not called"),
      });`;
    await typescript_route.directory.createDirectory();
    await helper_file.directory.createDirectory();
    await typescript_route.write(route_source);
    await helper_file.write(`import p from "pema";
      export default { body: p({ message: p.string }) };`);
    try {
      let failed = false;
      try {
        await build(fixture, { mode: "production" });
      } catch (error) {
        failed = true;
        const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "gu");
        const diagnostic = String(error).replace(ansi, "");
        assert(diagnostic.includes(
          "body schema requires contentType to be set")).true();
        const location = runtime.name === "bun"
          ? ".primate-validate-routes.js:"
          : "primate-route:index:4";
        assert(diagnostic.includes(location)).true();
      }
      assert(failed).true();
      await helper_file.write(`import p from "pema";
        setInterval(() => {}, 1000);
        export default {
          body: p({ message: p.string }),
          contentType: "application/json",
        };`);
      await build(fixture, { mode: "production" });
      assert(await output.join(".primate-validate-routes.js").exists())
        .false();
    } finally {
      await clean();
    }
  });

test.case("route validation retains native-addon resolution", async assert => {
  await link_packages();
  await clean();
  const wrapper = node_modules.join("validation-native-wrapper");
  const binding = node_modules.join("validation-native-binding");
  const binary = `fixture.${runtime.os}-${runtime.arch}.node`;
  const contents = "fixture binding must not execute during validation\n";
  try {
    await wrapper.createDirectory();
    await binding.createDirectory();
    await wrapper.join("package.json").writeJSON({
      name: "validation-native-wrapper",
      main: "index.cjs",
    });
    await wrapper.join("index.cjs").write(`module.exports = {
      load() { return require("validation-native-binding"); },
    };`);
    await binding.join("package.json").writeJSON({
      name: "validation-native-binding",
      main: binary,
    });
    await binding.join(binary).write(contents);
    const imported = 'import addon from "validation-native-wrapper";';
    await route_file.directory.createDirectory();
    await route_file.write(`${imported}
      import route from "primate/route";
      export default route({ get: () => addon.load() });`);

    await build(fixture, { mode: "production" });
    assert(await output.join("server.js").exists()).true();
    assert(await output.join("native", binary).text()).equals(contents);
    assert(await fixture.join("server-started").exists()).false();
    assert(await output.join(".primate-validate-routes.js").exists()).false();

    await route_file.write(`${imported}\n${declaration(false)}`);
    let failed = false;
    try {
      await build(fixture, { mode: "production" });
    } catch (error) {
      failed = true;
      assert(String(error).includes(
        "body schema requires contentType to be set")).true();
    }
    assert(failed).true();
    assert(await output.join("server.js").exists()).false();
    assert(await output.join(".primate-validate-routes.js").exists()).false();
  } finally {
    await clean();
    await wrapper.remove();
    await binding.remove();
  }
});

function mock_app(contents: string) {
  return {
    root: fixture,
    path: { build: output },
    conditions: new Set<string>(),
    config: () => [],
    plugins: () => [{
      name: "test-route-graph",
      setup(bundler: PluginBuild) {
        bundler.onResolve({ filter: /^app:routes$/ }, () => ({
          namespace: "test-routes", path: "routes",
        }));
        bundler.onLoad({ filter: /.*/, namespace: "test-routes" }, () => ({
          contents,
          loader: "js",
        }));
      },
    }],
  } as unknown as BuildApp;
}

const bundle_options = {
  absWorkingDir: fixture.path,
  bundle: true,
  format: "esm" as const,
  platform: "node" as const,
};

test.case("production build accepts a route with a retained handle",
  async assert => {
    await link_packages();
    await clean();
    try {
      await route_file.directory.createDirectory();
      await route_file.write(declaration(true,
        "setInterval(() => {}, 1000);"));
      await build(fixture, { mode: "production" });
      assert(await output.join("server.js").exists()).true();
      assert(await output.join(".primate-validate-routes.js").exists())
        .false();
    } finally {
      await clean();
    }
  });

test.case("production validates routes with equivalent custom outdirs",
  async assert => {
    await link_packages();
    await clean();
    const absolute = fixture.join("custom-build");
    const cases = [
      { outdir: "./build", directory: output },
      { outdir: "dist/../build", directory: output },
      { outdir: absolute.path, directory: absolute },
    ];
    try {
      await route_file.directory.createDirectory();
      for (const { outdir, directory } of cases) {
        await route_file.write(declaration(false));
        let failed = false;
        try {
          await build(fixture, { mode: "production", outdir });
        } catch (error) {
          failed = true;
          assert(String(error).includes(
            "body schema requires contentType to be set")).true();
        }
        assert(failed).true();
        assert((await directory.join("build.json").text()).trim())
          .equals("{}");
        assert(await directory.join(".primate-validate-routes.js").exists())
          .false();

        await route_file.write(declaration(true,
          "setInterval(() => {}, 1000);"));
        await build(fixture, { mode: "production", outdir });
        assert(await directory.join("server.js").exists()).true();
        assert(await directory.join(".primate-validate-routes.js").exists())
          .false();
      }
    } finally {
      await clean();
      if (await absolute.exists()) await absolute.remove();
    }
  });

test.case("unsettled top-level await times out and cleans up",
  async assert => {
    await output.createDirectory();
    let failed = false;
    try {
      await validate_routes(mock_app(`setInterval(() => {}, 1000);
        await new Promise(() => {});`), bundle_options, 500);
    } catch (error) {
      failed = true;
      assert(String(error).includes("timed out after 500 ms")).true();
    }
    assert(failed).true();
    assert(await output.join(".primate-validate-routes.js").exists())
      .false();
  });
