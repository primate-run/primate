import build from "@primate/core/build";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import runtime from "@rcompat/runtime";
import { symlink, writeFile } from "node:fs/promises";
import targets from "#targets";

const destination = "vendor/runtime/runtime.data";
const exe = targets.find(t => t.name === "desktop")?.exe ?? "app";
const project_root = (await runtime.projectRoot()).path.replace(
  /\/packages\/native$/, "");

async function fixture(root: string, declare: boolean) {
  const dir = fs.ref(root);
  await dir.createDirectory();
  await dir.join("config").createDirectory();
  await dir.join("routes").createDirectory();

  await writeFile(`${dir.path}/config/app.ts`, declare
    ? `
import native from "@primate/native";
import config from "primate/config";
import declare from "../sidecar-module.ts";

export default config({
  modules: [native(), declare()],
});
`
    : `
import native from "@primate/native";
import config from "primate/config";

export default config({
  modules: [native()],
});
`);

  if (declare) {
    await writeFile(`${dir.path}/sidecar-module.ts`, `
export default function() {
  return {
    name: "fixture-sidecar",
    setup({ onBuild }) {
      onBuild(app => {
        app.sidecar({
          source: app.root.join("sidecar", "runtime.data"),
          destination: ${JSON.stringify(destination)},
        });
      });
    },
  };
}
`);
    await dir.join("sidecar").createDirectory();
    await dir.join("sidecar/runtime.data").write("sidecar-ok");
  }

  const modules = `${dir.path}/node_modules`;
  await dir.join("node_modules/@primate").createDirectory();
  const link = (package_dir: string, name: string) =>
    symlink(package_dir, `${modules}/${name}`, "dir");
  for (const name of ["core", "native"]) {
    await link(`${project_root}/packages/${name}`, `@primate/${name}`);
  }
  await link(`${project_root}/packages/primate`, "primate");
  return dir;
}

const bun = runtime.name === "bun";
const home = await runtime.projectRoot();

test.case("a natively built app copies declared sidecars", async assert => {
  if (!bun) return;
  const sandbox = fs.ref("/tmp")
    .join(`primate-native-sidecars-${process.pid}-declared`);
  const app = await fixture(sandbox.join("app").path, true);
  process.chdir(app.path);
  try {
    await build(app, {
      mode: "production", target: "desktop", outdir: "build",
    });

    assert(await app.join("build", exe).exists()).true();
    const copied = app.join("build", destination);
    assert(await copied.exists()).true();
    assert(await copied.text()).equals("sidecar-ok\n");
  } finally {
    process.chdir(home.path);
    await sandbox.remove({ recursive: true });
  }
});

test.case("an app without declarations copies nothing", async assert => {
  if (!bun) return;
  const sandbox = fs.ref("/tmp")
    .join(`primate-native-sidecars-${process.pid}-undeclared`);
  const app = await fixture(sandbox.join("app").path, false);
  process.chdir(app.path);
  try {
    await build(app, {
      mode: "production", target: "desktop", outdir: "build",
    });

    assert(await app.join("build", exe).exists()).true();
    assert(await app.join("build", "vendor").exists()).false();
  } finally {
    process.chdir(home.path);
    await sandbox.remove({ recursive: true });
  }
});