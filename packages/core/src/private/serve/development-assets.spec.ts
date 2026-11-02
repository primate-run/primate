import build from "#build/index";
import type ServeApp from "#serve/App";
import http from "@rcompat/http";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";

const core = await runtime.projectRoot(import.meta.dirname);
const fixture = core.join("test/fixtures/development-assets");

async function link_packages(root: typeof core) {
  const modules = root.join("node_modules");
  const scope = modules.join("@primate");
  const packages = core.directory;
  await scope.createDirectory();
  for (const [link, target] of [
    [modules.join("primate"), packages.join("primate")],
    [modules.join("pema"), packages.join("pema")],
    [scope.join("core"), packages.join("core")],
  ]) {
    if (!await link.exists()) {
      await link.createLink(target, { targetType: "directory" });
    }
  }
}

async function application(root: typeof core) {
  await link_packages(root);
  await build(root, { mode: "development" });
  const server = root.join("build/server.0.js");
  for (let attempt = 0; attempt < 100 && !await server.exists(); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  if (!await server.exists()) {
    throw new Error("development server did not build");
  }
  return server.import("default") as Promise<ServeApp>;
}

const request = (app: ServeApp, pathname: string) =>
  globalThis.fetch(new URL(pathname, app.url));

test.case("serves page and assets in development", async assert => {
  const app = await application(fixture);
  try {
    const page = await request(app, "/");
    assert(page.status).equals(http.Status.OK);
    assert(await page.text()).equals("development assets");

    const client = fixture.join("build/client");
    const assets = (await client.files({ recursive: true }))
      .filter(file => file.extension === ".css" || file.extension === ".js");
    assert(assets.some(file => file.extension === ".css")).true();
    assert(assets.some(file => file.extension === ".js")).true();
    for (const asset of assets) {
      const relative = asset.relativeTo(client).replaceAll("\\", "/");
      const response = await request(app, `/${relative}`);
      assert(response.status).equals(http.Status.OK);
    }

    const statik = await request(app, "/public.txt");
    assert(statik.status).equals(http.Status.OK);
    assert(await statik.text()).equals("public asset\n");

    const missing = await request(app, "/missing.js");
    assert(missing.status).equals(http.Status.NOT_FOUND);
  } finally {
    app.stop();
  }
});
