import declare_sidecars from "#sidecars";
import fs from "@rcompat/fs";
import test from "@rcompat/test";
import type { FileRef } from "@rcompat/fs";
import type { Sidecar } from "@primate/core";
import type { BuildApp } from "@primate/core";

const runtime_files = [
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "pyodide-lock.json",
  "pyodide.mjs",
  "python_stdlib.zip",
];

type Declared = { source: string; destination: string };

function stub_app(root: FileRef): [BuildApp, () => Declared[]] {
  const declared: Declared[] = [];
  return [
    {
      root,
      sidecar: ({ source, destination }: Sidecar) => {
        declared.push({ source: source.path, destination });
      },
    } as unknown as BuildApp,
    () => declared,
  ];
}

async function home(): Promise<FileRef> {
  const fixture = fs.ref(import.meta.dirname)
    .join("../../build", "pyodide-declare");
  await fixture.remove({ recursive: true });
  await fixture.createDirectory();
  return fixture;
}

test.case("declares the pyodide runtime files as sidecars", async assert => {
  const fixture = await home();
  try {
    const pyodide = fixture.join("node_modules", "pyodide");
    await pyodide.directory.createDirectory();
    for (const name of [...runtime_files, "package.json", "README.md"]) {
      await pyodide.join(name).write(`${name}\n`);
    }

    const [app, declared] = stub_app(fixture);
    await declare_sidecars(app);

    const declarations = declared();
    assert(declarations.length).equals(runtime_files.length);
    for (const name of runtime_files) {
      const declaration = declarations.find(
        found => found.destination === `node_modules/pyodide/${name}`);
      assert(declaration).defined();
      assert(declaration!.destination).equals(`node_modules/pyodide/${name}`);
      assert(declaration!.source).equals(pyodide.join(name).path);
    }
  } finally {
    await fixture.remove({ recursive: true });
  }
});

test.case("declares nothing without a pyodide package", async assert => {
  const fixture = await home();
  try {
    const [app, declared] = stub_app(fixture);
    await declare_sidecars(app);
    assert(declared().length).equals(0);
  } finally {
    await fixture.remove({ recursive: true });
  }
});