import fs from "@rcompat/fs";
import is from "@rcompat/is";
import test from "@rcompat/test";

type Manifest = {
  imports: {
    "#vendored/wasm_exec": {
      "@primate/source": string;
      default: string;
    };
  };
};

const root = await fs.ref(import.meta.dirname)
  .discover("package.json");
const installed = fs.ref(
  `/tmp/opencode/primate-go-package-${crypto.randomUUID()}`,
);

test.ended(async () => {
  if (await installed.exists()) await installed.remove({ recursive: true });
});

test.case("resolves wasm_exec from a source-free package", async assert => {
  const manifest = JSON.parse(
    await root.join("package.json").text(),
  ) as Manifest;
  const vendored = manifest.imports["#vendored/wasm_exec"];
  assert(vendored).equals({
    "@primate/source": "./src/private/vendored/wasm_exec.js",
    default: "./lib/private/vendored/wasm_exec.js",
  });

  await installed.join("lib/public").createDirectory();
  await installed.join("lib/private/vendored").createDirectory();
  await installed.join("package.json").writeJSON({
    type: "module",
    imports: { "#vendored/wasm_exec": vendored.default },
  });
  await installed.join("lib/public/env.js").write(
    await root.join("src/public/env.ts").text(),
  );
  await root.join("src/private/vendored/wasm_exec.js")
    .copy(installed.join("lib/private/vendored/wasm_exec.js"));

  assert(await installed.join("src").exists()).false();
  const env = await installed.join("lib/public/env.js").import("default");
  assert(is.function(env)).true();
});
