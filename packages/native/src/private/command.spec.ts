import command from "#command";
import test from "@rcompat/test";
import runtime from "@rcompat/runtime";

const init = {
  exe: "app",
  files: ["main.js"],
  flags: "--target=bun-darwin-arm64",
};

test.case("compiles with bun on the bun runtime", assert => {
  if (runtime.name !== "bun") return;
  const compiled = command(init);
  assert(compiled.includes("bun build")).true();
  assert(compiled.includes("--conditions=runtime --compile --minify")).true();
  assert(compiled.includes(init.flags)).true();
  assert(compiled.includes("build/main.js")).true();
  assert(compiled.includes("build/app")).true();
});

test.case("rejects runtimes other than bun, including deno", assert => {
  if (runtime.name === "bun") return;
  assert(() => command(init)).throws("unsupported_runtime");
  assert(() => command(init)).throws(Error);
});