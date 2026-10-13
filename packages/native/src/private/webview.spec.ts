import test from "@rcompat/test";
import runtime from "@rcompat/runtime";

const targets = [
  "darwin-arm64",
  "darwin-x64",
  "linux-x64",
  "windows-x64",
] as const;

const bun = runtime.name === "bun";

test.case("target exports resolve packaged webview sidecars", async assert => {
  if (!bun) return;
  for (const target of targets) {
    const module = await import(`../public/target/${target}.js`);
    const sidecar = module.default as unknown;
    assert(typeof sidecar).equals("string");
    assert(String(sidecar).endsWith(
      `/platform/${target}/webview.bin`,
    )).true();
  }
});

test.case("default target resolves the host sidecar", async assert => {
  if (!bun) return;
  const host = `${process.platform}-${process.arch}`;
  const [{ default: detected }, { default: explicit }] = await Promise.all([
    import("../public/target/default.js"),
    import(`../public/target/${host}.js`),
  ]);
  assert(detected).equals(explicit);
});
