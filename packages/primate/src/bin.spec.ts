import runtime from "@rcompat/runtime";
import test from "@rcompat/test";
import { spawn } from "node:child_process";

type Result = {
  code: number | null;
  output: string;
};

const root = await runtime.projectRoot();
const bin = root.join("lib/bin.js").path;
const source_bin = root.join("src/bin.ts").path;

function run(args: string[]): Promise<Result> {
  const runtime_args = runtime.name === "deno"
    ? ["run", "-A", bin, ...args]
    : [bin, ...args];

  return new Promise((resolve, reject) => {
    const child = spawn(runtime.bin, runtime_args, {
      cwd: root.path,
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", chunk => output += chunk);
    child.stderr.on("data", chunk => output += chunk);
    child.once("error", reject);
    child.once("close", code => resolve({ code, output }));
  });
}

test.case("build failure exits nonzero", async assert => {
  const result = await run(["build", "--log", "invalid"]);

  assert(result.code).equals(1);
  assert(result.output).includes("expected");
});

test.case("migration validation failure exits nonzero", async assert => {
  const result = await run(["migration", "create"]);

  assert(result.code).equals(1);
  assert(result.output).includes("migration create requires a");
  assert(result.output).includes("--name");
});

test.case("serve failure exits nonzero", async assert => {
  const result = await run(["serve", "--outdir", "missing-build"]);

  assert(result.code).equals(1);
  assert(result.output).includes("missing-build/server.js");
});

test.case("source CLI resolves workspace sources", async assert => {
  if (runtime.name !== "node") return;

  const result = await new Promise<Result>((resolve, reject) => {
    const child = spawn(runtime.bin, [
      "--conditions=@primate/source",
      source_bin,
      "build",
      "--log",
      "invalid",
    ], {
      cwd: root.path,
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", chunk => output += chunk);
    child.stderr.on("data", chunk => output += chunk);
    child.once("error", reject);
    child.once("close", code => resolve({ code, output }));
  });

  assert(result.code).equals(1);
  assert(result.output).includes("expected");
});
