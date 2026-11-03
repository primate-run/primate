import facade_symbols from "#app/facade-symbols";
import bundle_app from "#bundle/app/index";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";

test.case("bundles aliases from files and virtual entries", async assert => {
  const project = await runtime.projectRoot(import.meta.dirname);
  const root = project.join(`.app-bundle-${crypto.randomUUID()}`);
  try {
    await root.join("config").createDirectory();
    await root.join("stores").createDirectory();
    await root.join("node_modules/@primate").createDirectory();
    await root.join("node_modules/@primate/core").createLink(project.path, {
      targetType: "directory",
    });
    await root.join("package.json").writeJSON({ type: "module" });
    await root.join("tsconfig.json").writeJSON({
      compilerOptions: {
        baseUrl: ".",
        paths: {
          "@settings/*": ["config/*"],
          "@stores/*": ["stores/*"],
        },
      },
    });
    await root.join("config/port.ts").write("export default 17655;");
    const config_entry = root.join("config/app.ts");
    await config_entry.write(`
      import config from "@primate/core/config";
      import port from "@settings/port";
      export default config({ http: { port } });
    `);

    const facade = await bundle_app(root, config_entry);
    assert(facade[facade_symbols.config].http.port).equals(17655);

    const store = root.join("stores/User.ts");
    await store.write(`
      import port from "@settings/port";
      export default { port };
    `);
    const virtual_entry = `
      import User from ${JSON.stringify(store.path)};
      export default User;
    `;
    assert(await bundle_app(root, {
      contents: virtual_entry,
      name: "migration-stores.js",
    })).equals({ port: 17655 });
  } finally {
    await root.remove();
  }
});

test.case("reports diagnostics and removes temporary output", async assert => {
  const project = await runtime.projectRoot(import.meta.dirname);
  const root = project.join(`.app-bundle-${crypto.randomUUID()}`);
  const artifacts = () => root.files({
    filter: file => file.name.startsWith(".primate-app-"),
  });
  try {
    await root.join("package.json").writeJSON({ type: "module" });
    const entry = root.join("config.ts");
    await entry.write('import value from "missing"; export default value;');
    let diagnostic = "";
    try {
      await bundle_app(root, entry);
    } catch (cause) {
      diagnostic = String(cause);
    }
    assert(diagnostic).includes("missing");
    assert((await artifacts()).length).equals(0);

    await entry.write('throw new Error("evaluation failed");');
    let evaluation = "";
    try {
      await bundle_app(root, entry);
    } catch (cause) {
      evaluation = String(cause);
    }
    assert(evaluation).includes("evaluation failed");
    assert((await artifacts()).length).equals(0);
  } finally {
    await root.remove();
  }
});
