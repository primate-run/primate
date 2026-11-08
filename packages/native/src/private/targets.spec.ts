import targets from "#targets";
import test from "@rcompat/test";

const platform_targets =
  ["linux-x64", "windows-x64", "darwin-x64", "darwin-arm64"];

test.case("compiles every platform target with bun", assert => {
  for (const name of platform_targets) {
    const target = targets.find(t => t.name === name)!;
    assert(target.flags.startsWith("--target=bun-")).true();
    assert(target.flags.endsWith(`-${name}`)).true();
    assert(target.conditions.includes("bun")).true();
    assert(target.externals.includes("bun:*")).true();
  }
});

test.case("adds a desktop target for the host platform", assert => {
  const desktop = targets.find(t => t.name === "desktop");
  assert(desktop).defined();
  assert(desktop?.target).equals(`${process.platform}-${process.arch}`);
});

test.case("keeps the desktop target's exe and runtime conditions", assert => {
  const desktop = targets.find(t => t.name === "desktop")!;
  assert(desktop.conditions.includes("bun")).true();
  assert(desktop.externals.includes("bun:*")).true();
});

test.case("offers an ios target and an ios-device target", assert => {
  for (const name of ["ios", "ios-device"]) {
    const target = targets.find(t => t.name === name)!;
    assert(target).defined();
    assert(target.target).equals(name);
    assert(target.externals.includes("node:*")).true();
  }
});

test.case("compiles no executable for the ios targets", assert => {
  for (const name of ["ios", "ios-device"]) {
    const target = targets.find(t => t.name === name)!;
    assert(target.flags).equals("");
  }
});