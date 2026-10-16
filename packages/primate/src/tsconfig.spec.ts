import test from "@rcompat/test";
import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const repository = path.resolve(import.meta.dirname, "../../..");

async function manifest(directory: string) {
  const contents = await readFile(
    path.join(repository, "packages", directory, "package.json"),
    "utf8",
  );
  return JSON.parse(contents) as { name: string; version: string };
}

test.case("packed tsconfig typechecks a disposable consumer", async assert => {
  const temporary = await mkdtemp(
    path.join(repository, ".primate-consumer-"),
  );
  const artifacts = path.join(temporary, "artifacts");
  const consumer = path.join(temporary, "consumer");

  async function extract(directory: string, target: string) {
    const { name, version } = await manifest(directory);
    const filename = `${name.replace("@primate/", "primate-")}-${version}.tgz`;
    const destination = path.join(consumer, "node_modules", target);
    await mkdir(destination, { recursive: true });
    await exec("tar", [
      "-xzf",
      path.join(artifacts, filename),
      "-C",
      destination,
      "--strip-components=1",
    ]);
  }

  try {
    await mkdir(artifacts, { recursive: true });
    await exec("flog", [
      "pack",
      "--workspace", "pema",
      "--workspace", "@primate/core",
      "--workspace", "primate",
      "--destination", artifacts,
    ], { cwd: repository });

    await extract("pema", "pema");
    await extract("core", "@primate/core");
    await extract("primate", "primate");

    await mkdir(path.join(consumer, "config"), { recursive: true });
    await writeFile(path.join(consumer, "package.json"), JSON.stringify({
      private: true,
      type: "module",
    }));
    await writeFile(path.join(consumer, "tsconfig.json"), JSON.stringify({
      extends: "primate/tsconfig",
      compilerOptions: {
        paths: { "@/*": ["./*"] },
      },
      include: ["config", "typecheck.ts"],
    }));
    await writeFile(path.join(consumer, "config", "app.ts"), [
      'import config from "primate/config";',
      "export default config({});",
    ].join("\n"));
    await writeFile(path.join(consumer, "typecheck.ts"), [
      'import app from "@/config/app";',
      "void app;",
    ].join("\n"));

    const result = await exec(
      path.join(repository, "node_modules", ".bin", "tsc"),
      ["--noEmit", "--project", "tsconfig.json"],
      { cwd: consumer },
    );
    assert(result.stderr).equals("");
  } finally {
    await rm(temporary, { force: true, recursive: true });
  }
});
