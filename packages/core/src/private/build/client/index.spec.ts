import type BuildApp from "#build/App";
import { client_conditions } from "#build/client/index";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import { build } from "esbuild";
import { mkdir, symlink } from "node:fs/promises";

const fixture = fs.ref(import.meta.dirname)
  .join("../../../../test/fixtures/client-conditions");
const modules = fixture.join("node_modules");

function app(conditions: string[]) {
  return {
    conditions: new Set<string>(),
    config(path: string) {
      if (path === "conditions") return conditions;
      throw new Error(`unexpected config path: ${path}`);
    },
  } as BuildApp;
}

async function bundle(path: string, conditions: string[]) {
  await mkdir(modules.path, { recursive: true });
  const link = modules.join("source-conditional");
  if (!await link.exists()) {
    await symlink(fixture.join("source-conditional").path, link.path, "dir");
  }
  const result = await build({
    bundle: true,
    conditions: client_conditions(app(conditions)),
    stdin: {
      contents: `import value from ${JSON.stringify(path)};
        console.log(value);`,
      resolveDir: fixture.path,
    },
    write: false,
  });
  return result.outputFiles![0].text;
}

test.ended(async () => {
  if (await modules.exists()) await modules.remove();
});

test.case("configured conditions resolve source-only package exports",
  async assert => {
    const output = await bundle(
      "source-conditional/source-only",
      ["@primate/source"],
    );

    assert(output.includes("SOURCE_ONLY_EXPORT")).true();
  });

test.case("default package exports remain unchanged", async assert => {
  const output = await bundle("source-conditional/default", []);

  assert(output.includes("DEFAULT_EXPORT")).true();
  assert(output.includes("SOURCE_EXPORT")).false();
});
