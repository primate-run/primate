import default_module from "#default";
import fs from "@rcompat/fs";
import test from "@rcompat/test";

const root = fs.ref(`/tmp/primate-go-filename-${Date.now()}`);

async function staged(directory: typeof root) {
  return (await directory.list())
    .map(file => file.name)
    .filter(name => name.startsWith(".primate-"));
}

test.ended(async () => {
  if (await root.exists()) await root.remove({ recursive: true });
});

test.case(
  "passes nested route filenames with shell syntax literally",
  async assert => {
    const directory = root.join("nested");
    const basename = "handler$(touch injected)";
    const source = directory.join(`${basename}.go`);
    const wasm = directory.join(`${basename}.wasm`);
    const marker = directory.join("injected");

    await directory.createDirectory();
    await source.write("package main\nfunc main() {}\n");
    await default_module.compile(wasm, source);

    assert(await marker.exists()).false();
    assert(await source.exists()).true();
    assert(await wasm.exists()).true();
    assert(await staged(directory)).equals([]);
  },
);

test.case(
  "does not collide with valid route artifact names",
  async assert => {
    const directory = root.join("collision");
    const source = directory.join("primate-0.go");
    const wasm = directory.join("primate-0.wasm");
    await directory.createDirectory();
    await source.write("package main\nfunc main() {}\n");
    await default_module.compile(wasm, source);

    assert(await source.text()).equals("package main\nfunc main() {}\n");
    assert(await wasm.exists()).true();
    assert(await staged(directory)).equals([]);
  },
);

test.case(
  "removes staged files when Go compilation fails",
  async assert => {
    const directory = root.join("failure");
    const source = directory.join("primate-0.go");
    const wasm = directory.join("primate-0.wasm");
    await directory.createDirectory();
    await source.write("not valid Go");
    await wasm.write("existing output");

    let failed = false;
    try {
      await default_module.compile(wasm, source);
    } catch {
      failed = true;
    }

    assert(failed).true();
    assert(await source.text()).equals("not valid Go\n");
    assert(await wasm.text()).equals("existing output\n");
    assert(await staged(directory)).equals([]);
  },
);
