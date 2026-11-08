import env from "@rcompat/env";
import fs from "@rcompat/fs";
import io from "@rcompat/io";
import runtime from "@rcompat/runtime";

const mode = runtime.args[0];
if (mode !== "tooling" && mode !== "command") {
  throw new Error("expected tooling or command benchmark mode");
}
const app = fs.ref(import.meta.dirname).directory;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
const route_name = `toolingbenchmark${suffix}`;
const route = app.join("routes", route_name);
const index = route.join("Index.kt");
const cidfile = app.join(".primate-kotlin", `benchmark-${suffix}.cid`);
const port = 20_000 + Number.parseInt(suffix, 16) % 30_000;
const origin = `http://127.0.0.1:${port}/${route_name}`;
let output = "";

function source(value: string) {
  return `package toolingbenchmark.s${suffix}

import run.primate.Route

fun main() {
  Route.get { "${value}" }
}
`;
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  await stream.pipeTo(new WritableStream({
    write(chunk) {
      output += decoder.decode(chunk, { stream: true });
    },
  }));
}

async function wait_for(value: string) {
  for (let attempt = 0; attempt < 1_200; attempt++) {
    try {
      const response = await fetch(origin, {
        signal: AbortSignal.timeout(1_000),
      });
      if (response.status === 200 && await response.text() === value) return;
    } catch { /* Wait for the bounded benchmark phase. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`timed out waiting for ${value}`);
}

await route.createDirectory();
await index.write(source("initial"));
const cli = app.join("node_modules", "primate", "lib", "bin.js");
const child = io.spawn(runtime.bin, [cli.path, "dev"], {
  cwd: app.path,
  env: {
    ...env.toJSON(),
    HOST: "127.0.0.1",
    PORT: String(port),
    PRIMATE_KOTLIN_TOOLING_CIDFILE: cidfile.path,
    PRIMATE_KOTLIN_TOOLING_MODE: mode,
  },
  stdio: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  timeout: 600_000,
});
void collect(child.stdout);
void collect(child.stderr);

const timings: number[] = [];
let cold: number;
let memory = "not persistent in command mode";
let shutdown: number;
try {
  let started = performance.now();
  await wait_for("initial");
  cold = Math.round(performance.now() - started);
  await index.write(source("warmup"));
  await wait_for("warmup");
  for (let iteration = 0; iteration < 5; iteration++) {
    const value = `edit-${iteration}`;
    started = performance.now();
    await index.write(source(value));
    await wait_for(value);
    timings.push(Math.round(performance.now() - started));
  }
  if (mode === "tooling") {
    const cid = (await cidfile.text()).trim();
    const top = await io.run(`podman top ${cid} -eo pid,rss,comm`);
    memory = top.success ? top.stdout.trim() : top.stderr.trim();
  }
  started = performance.now();
  child.kill("SIGTERM");
  await child.status;
  shutdown = Math.round(performance.now() - started);
} catch (error) {
  throw new Error(`${String(error)}\n${output}`, { cause: error });
} finally {
  child.kill("SIGKILL");
  await route.remove({ recursive: true });
  if (await cidfile.exists()) await cidfile.remove();
}

console.log(JSON.stringify({ cold, memory, mode, shutdown, timings }, null, 2));
