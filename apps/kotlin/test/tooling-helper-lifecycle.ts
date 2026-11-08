import fs from "@rcompat/fs";
import io from "@rcompat/io";

const root = fs.ref(import.meta.dirname).directory.directory.directory;
const app = root.join("apps", "kotlin");
const backend = root.join("backends", "kotlin");
const launcher = backend.join("tooling.sh");
const helper = root.join("packages", "kotlin", "lib", "private", "tooling",
  "ToolingHelper.java");
const marker = backend.join("build", "tooling-lifecycle-active");
const encoder = new TextEncoder();

async function wait_for_marker() {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await marker.exists()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error("Tooling lifecycle task did not start");
}

async function bounded_status(child: ReturnType<typeof io.spawn>) {
  return Promise.race([
    child.status,
    new Promise<never>((_, reject) => setTimeout(() =>
      reject(new Error("Tooling helper shutdown exceeded 8 seconds")), 8_000)),
  ]);
}

for (const scenario of [
  { active: false, mode: "CLOSE" },
  { active: false, mode: "EOF" },
  { active: true, mode: "CLOSE" },
  { active: true, mode: "EOF" },
] as const) {
  if (await marker.exists()) await marker.remove();
  const child = io.spawn(launcher.path, [helper.path, app.path], {
    cwd: app.path,
  });
  const reader = child.stdout.getReader();
  const ready = new TextDecoder().decode((await reader.read()).value);
  if (!ready.startsWith("READY\t1\t")) {
    throw new Error(`Tooling helper did not become ready: ${ready}`);
  }
  const writer = child.stdin.getWriter();
  if (scenario.active) {
    const task = encoder.encode("primateToolingLifecycle").toBase64();
    await writer.write(encoder.encode(`BUILD\t1\t${task}\n`));
    await wait_for_marker();
  }
  const started = performance.now();
  if (scenario.mode === "CLOSE") {
    await writer.write(encoder.encode("CLOSE\n"));
  }
  await writer.close();
  try {
    await bounded_status(child);
  } catch (error) {
    child.kill("SIGKILL");
    throw error;
  }
  const elapsed = Math.round(performance.now() - started);
  if (elapsed > 8_000) {
    throw new Error(`${scenario.mode} shutdown took ${elapsed}ms`);
  }
  const state = scenario.active ? "active" : "idle";
  console.log(`Kotlin Tooling ${state} ${scenario.mode} shutdown passed in `
    + `${elapsed}ms`);
}
