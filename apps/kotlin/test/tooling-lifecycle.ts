import env from "@rcompat/env";
import fs from "@rcompat/fs";
import io from "@rcompat/io";
import runtime from "@rcompat/runtime";

const app = fs.ref(import.meta.dirname).directory;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
const route_name = `toolinglifecycle${suffix}`;
const routes = app.join("routes", route_name);
const index = routes.join("Index.kt");
const cidfile = app.join(".primate-kotlin", `tooling-${suffix}.cid`);
const port = 20_000 + Number.parseInt(suffix, 16) % 30_000;
const origin = `http://127.0.0.1:${port}/${route_name}`;
let output = "";

function source(value: string) {
  return `package toolinglifecycle.s${suffix}

import run.primate.Route

fun main() {
  Route.get { "${value}" }
}
`;
}

async function wait_for(
  description: string,
  probe: () => Promise<boolean>,
  attempts = 2_400,
) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      if (await probe()) return;
    } catch { /* Wait for the requested state. */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for ${description}`);
}

async function body() {
  const response = await fetch(origin, { signal: AbortSignal.timeout(1_000) });
  return response.status === 200 ? response.text() : "";
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  await stream.pipeTo(new WritableStream({
    write(chunk) {
      output += decoder.decode(chunk, { stream: true });
    },
  }));
}

async function command_output(command: string) {
  const result = await io.run(command);
  if (!result.success) throw new Error(result.stderr);
  return result.stdout.trim();
}

await routes.createDirectory();
await index.write(source("initial"));
const cli = app.join("node_modules", "primate", "lib", "bin.js");
const args = runtime.name === "deno"
  ? ["run", "-A", cli.path, "dev"]
  : [cli.path, "dev"];
const child = io.spawn(runtime.bin, args, {
  cwd: app.path,
  env: {
    ...env.toJSON(),
    HOST: "127.0.0.1",
    PORT: String(port),
    PRIMATE_KOTLIN_TOOLING_CIDFILE: cidfile.path,
  },
  stdio: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  timeout: 300_000,
});
void collect(child.stdout);
void collect(child.stderr);

try {
  await wait_for("initial Kotlin response", async () =>
    await body() === "initial");
  await index.write(source("changed"));
  await new Promise(resolve => setTimeout(resolve, 500));
  if (await body() !== "initial") {
    throw new Error("Kotlin build completed before active shutdown probe");
  }
  const cid = (await cidfile.text()).trim();
  const [hostUid, hostGid, containerUid, containerGid] = await Promise.all([
    command_output("id -u"),
    command_output("id -g"),
    command_output(`podman exec ${cid} id -u`),
    command_output(`podman exec ${cid} id -g`),
  ]);
  if (containerUid !== hostUid || containerGid !== hostGid) {
    throw new Error("Kotlin Tooling helper does not use the host UID/GID");
  }
  const containerHome = await command_output(`podman exec ${cid} sh -c '
    test -w "$HOME"
    test "$HOME" = /primate-home
    test "$GRADLE_USER_HOME" = /primate-home
    test "$JAVA_TOOL_OPTIONS" = -Duser.home=/primate-home
  '`);
  if (containerHome !== "") {
    throw new Error("Kotlin Tooling helper home check produced output");
  }
  const shutdown = performance.now();
  child.kill("SIGTERM");
  await child.status;
  await wait_for("Kotlin Tooling helper shutdown", async () => {
    const inspected = await io.run(`podman inspect ${cid}`);
    return !inspected.success;
  }, 300);
  if (performance.now() - shutdown > 15_000) {
    throw new Error("Kotlin Tooling active shutdown exceeded 15 seconds");
  }
} catch (error) {
  throw new Error(`${String(error)}\n${output}`, { cause: error });
} finally {
  child.kill("SIGTERM");
  await routes.remove({ recursive: true });
  if (await cidfile.exists()) await cidfile.remove();
}

console.log(`Kotlin Tooling lifecycle passed on ${runtime.name}`);
