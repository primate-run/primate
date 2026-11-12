import io from "@rcompat/io";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";

const root = await runtime.projectRoot();
const bin = root.join("lib/bin.js").path;
const payload = {
  current: "0.46",
  to: "0.46",
  todos: [
    { packages: ["@primate/core"], todo: "Use `core`." },
    { packages: ["primate"], todo: "Use `primate/app`." },
  ],
};

async function run(flags: string[]) {
  const preload = "data:text/javascript,"
    + encodeURIComponent("globalThis.fetch = async () => new Response("
      + JSON.stringify(JSON.stringify(payload)) + ");");
  const args = runtime.name === "deno"
    ? ["run", "-A", "--import", preload, bin, "update", ...flags]
    : ["--import", preload, bin, "update", ...flags];
  const child = io.spawn(runtime.bin, args, {
    cwd: root.path,
    env: { NO_COLOR: "1" },
    timeout: 10_000,
    stdio: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  });
  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.status,
  ]);
  return { stdout, stderr, status };
}

test.case("update CLI filters, expands, and emits JSON flags", async assert => {
  if (runtime.name !== "node") return;
  const filtered = await run([]);
  assert(filtered.status.code).equals(0);
  assert(filtered.stdout).includes("@primate/core\n  - Use `core`.");
  assert(filtered.stdout).not.includes("\nprimate\n  - Use `primate/app`.");

  const all = await run(["--all"]);
  assert(all.status.code).equals(0);
  assert(all.stdout).includes("\nprimate\n  - Use `primate/app`.");

  const json = await run(["--json"]);
  assert(json.status.code).equals(0);
  assert(JSON.parse(json.stdout)).equals({
    ...payload,
    todos: [payload.todos[0]],
  });

  const full = await run(["--all", "--json"]);
  assert(full.status.code).equals(0);
  assert(JSON.parse(full.stdout)).equals(payload);
});
