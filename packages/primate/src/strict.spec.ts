import io from "@rcompat/io";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";

const root = await runtime.projectRoot(import.meta.dirname);
const source_bin = root.join("src/bin.ts").path;
const fixtures = root.join("test/fixtures");
const deprecated = fixtures.join("strict-deprecation");
const reference = fixtures.join("strict-reference");
const legacy_config = fixtures.join("legacy-config");

async function clean() {
  await Promise.all(
    [deprecated, reference, legacy_config].map(async fixture => {
      const output = fixture.join("build");
      if (await output.exists()) await output.remove({ recursive: true });
    }),
  );
}

async function run(cwd: string, args: string[]) {
  const child = io.spawn(runtime.bin, [
    "--conditions=@primate/source",
    source_bin,
    ...args,
  ], {
    cwd,
    timeout: 60_000,
  });
  const [status, stdout, stderr] = await Promise.all([
    child.status,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { ...status, output: stdout + stderr };
}

test.case("strict build handles only build-time deprecations", async assert => {
  await clean();
  try {
    const help = await run(deprecated.path, ["build", "--help"]);
    assert(help.success).true();
    assert(help.output).includes("--strict");

    const ordinary = await run(deprecated.path, ["build"]);
    assert(ordinary.success).true();
    assert(ordinary.output).includes("legacy config is deprecated");
    assert(ordinary.output).includes("legacy build hook is deprecated");

    const strict = await run(deprecated.path, ["build", "--strict"]);
    assert(strict.success).false();
    assert(strict.output).includes("strict build failed with 2 deprecation");

    const handler_reference = await run(reference.path, ["build", "--strict"]);
    assert(handler_reference.success).true();
    assert(handler_reference.output.includes("request.get() is deprecated"))
      .false();

    const ordinary_legacy = await run(legacy_config.path, ["build"]);
    assert(ordinary_legacy.success).true();
    assert(ordinary_legacy.output)
      .includes("primate/config is deprecated; use primate/app instead");

    const strict_legacy = await run(legacy_config.path, ["build", "--strict"]);
    assert(strict_legacy.success).false();
    assert(strict_legacy.output)
      .includes("strict build failed with 1 deprecation");
  } finally {
    await clean();
  }
});
