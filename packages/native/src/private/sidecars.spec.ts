import copy_sidecars from "#sidecars";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";
import type { FileRef } from "@rcompat/fs";
import type { Sidecar } from "@primate/core";

const fixtures = [{
  name: "runtime-image.data",
  destination: "vendor/runtime/runtime-image.data",
}, {
  name: "runtime-source.mjs",
  destination: "vendor/runtime/runtime-source.mjs",
}, {
  name: "catalog.json",
  destination: "shared/catalog.json",
}];

const sidecars = (root: FileRef): Sidecar[] => fixtures.map(
  ({ name, destination }) => ({
    source: root.join("declared", name),
    destination,
  }));

async function home(): Promise<FileRef> {
  const fixture = (await runtime.projectRoot()).join("build", "sidecars");
  await fixture.remove({ recursive: true });
  await fixture.createDirectory();
  return fixture;
}

async function declared_files(root: FileRef): Promise<FileRef> {
  const declared = root.join("declared");
  await declared.directory.createDirectory();
  for (const { name } of fixtures) {
    await declared.join(name).write(`${name}\n`);
  }
  return root.join("build");
}

test.case("copies declared files into the distribution root", async assert => {
  const fixture = await home();
  const build = await declared_files(fixture);
  try {
    await copy_sidecars(build, sidecars(fixture));

    for (const { name, destination } of fixtures) {
      const file = build.join(destination);
      assert(await file.exists()).true();
      assert(await file.text()).equals(`${name}\n`);
    }
  } finally {
    await fixture.remove({ recursive: true });
  }
});

test.case("copies nothing when no sidecars are declared", async assert => {
  const fixture = await home();
  const build = await declared_files(fixture);
  try {
    await copy_sidecars(build, []);
    assert(await build.join("vendor").exists()).false();
    assert(await build.join("shared").exists()).false();
  } finally {
    await fixture.remove({ recursive: true });
  }
});

test.case("fails the build for a missing declared sidecar", async assert => {
  const fixture = await home();
  const build = await declared_files(fixture);
  try {
    const with_missing: Sidecar[] = [
      ...sidecars(fixture),
      {
        source: fixture.join("declared", "absent.data"),
        destination: "vendor/runtime/absent.data",
      },
    ];
    let failure: unknown;
    await copy_sidecars(build, with_missing).catch(cause => failure = cause);

    assert(failure).defined();
    assert(String(failure)).includes("absent.data");
  } finally {
    await fixture.remove({ recursive: true });
  }
});