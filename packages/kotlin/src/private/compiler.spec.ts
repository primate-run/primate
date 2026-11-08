import compiler from "#compiler";
import type { CompilerOptions } from "#compiler";
import type { BuildApp } from "@primate/core";
import fs from "@rcompat/fs";
import test from "@rcompat/test";

const options: CompilerOptions = {
  artifacts: ".primate/build",
  bootstrap: ".primate/generated/Bootstrap.kt",
  command: "unused",
  extension: ".kt",
  inputs: ["build.gradle.kts", "gradle.properties", "buildSrc", "src"],
};

test.case("maps arbitrary route trees to canonical Kotlin scopes", assert => {
  const routes = fs.ref("/application/routes");
  assert(compiler.scope(routes.join("Index.kt"), routes)).equals("/");
  assert(compiler.scope(routes.join("ExtendedRoute/Index.kt"), routes))
    .equals("/extendedroute");
  assert(compiler.scope(routes.join("users/[id]/Index.kt"), routes))
    .equals("/users/[id]");
  assert(compiler.scope(routes.join("index/Index.kt"), routes))
    .equals("/index/index");
});

test.case("regenerates bootstrap imports for add rename and delete", assert => {
  const initial = compiler.source([
    { packageName: "routes.alpha", scope: "/alpha" },
    { packageName: "routes.beta", scope: "/beta" },
  ]);
  const regenerated = compiler.source([
    { packageName: "routes.alpha", scope: "/alpha" },
    { packageName: "routes.gamma", scope: "/gamma" },
  ]);
  assert(initial.includes("routes.beta.main")).true();
  assert(regenerated.includes("routes.beta.main")).false();
  assert(regenerated.includes("routes.gamma.main")).true();
  assert(regenerated.includes("Route.scope(\"/gamma\")")).true();
});

test.case("reads package declarations with trailing comments", assert => {
  assert(compiler.package_name(
    "package routes.gamma // ordinary Kotlin comment\n",
    "Gamma.kt",
  )).equals("routes.gamma");
});

test.case("fingerprints added and renamed inputs", async assert => {
  const root = fs.ref(import.meta.dirname)
    .join(`compiler-inputs-${crypto.randomUUID()}`);
  const routes = root.join("routes");
  const helperDir = root.join("src", "wasmJsMain", "kotlin", "helpers");
  const helper = helperDir.join("Original.kt");
  const gradle = root.join("build.gradle.kts");
  await routes.createDirectory();
  await routes.join("Index.kt").write("package routes.index\nfun main() {}\n");
  await helper.directory.createDirectory();
  await helper.write("package helpers\nfun value() = 1\n");
  await gradle.write("plugins {}\n");
  const app = {
    path: { routes },
    root,
  } as Pick<BuildApp, "path" | "root">;

  try {
    const initial = await compiler.prepare(app, options);
    const added = helperDir.join("Added.kt");
    await added.write("package helpers\nfun added() = 2\n");
    const helperAdd = await compiler.prepare(app, options);
    const renamed = helperDir.join("Renamed.kt");
    await renamed.write(await added.text());
    await added.remove();
    const helperRename = await compiler.prepare(app, options);
    const properties = root.join("gradle.properties");
    await properties.write("org.gradle.caching=true\n");
    const configAdd = await compiler.prepare(app, options);

    assert(initial.signature === helperAdd.signature).false();
    assert(helperAdd.signature === helperRename.signature).false();
    assert(helperRename.signature === configAdd.signature).false();
    assert(initial.watchFiles.includes(helper.path)).true();
    assert(initial.watchFiles.includes(gradle.path)).true();
    assert(initial.watchDirs.includes(helperDir.path)).true();
    assert(initial.watchDirs.includes(root.path)).true();
  } finally {
    await root.remove({ recursive: true });
  }
});

test.case("ignores generated buildSrc outputs and caches", async assert => {
  const root = fs.ref(import.meta.dirname)
    .join(`compiler-generated-${crypto.randomUUID()}`);
  const routes = root.join("routes");
  const source = root.join("buildSrc", "src", "main", "kotlin", "Build.kt");
  const output = root.join("buildSrc", "build", "classes", "Build.class");
  const cache = root.join("buildSrc", ".gradle", "history.bin");
  await routes.createDirectory();
  await routes.join("Index.kt").write("package routes.index\nfun main() {}\n");
  await source.directory.createDirectory();
  await source.write("fun build() = 1\n");
  await output.directory.createDirectory();
  await output.write("generated-1");
  await cache.directory.createDirectory();
  await cache.write("cached-1");
  const app = {
    path: { routes },
    root,
  } as Pick<BuildApp, "path" | "root">;

  try {
    const initial = await compiler.prepare(app, options);
    await output.write("generated-2");
    await cache.write("cached-2");
    const generatedEdit = await compiler.prepare(app, options);

    assert(initial.signature).equals(generatedEdit.signature);
    assert(initial.watchFiles.includes(source.path)).true();
    assert(initial.watchFiles.includes(output.path)).false();
    assert(initial.watchFiles.includes(cache.path)).false();
    assert(initial.watchDirs.includes(output.directory.path)).false();
    assert(initial.watchDirs.includes(cache.directory.path)).false();
  } finally {
    await root.remove({ recursive: true });
  }
});
