import env from "@rcompat/env";
import fs, { type FileRef } from "@rcompat/fs";
import io from "@rcompat/io";
import runtime from "@rcompat/runtime";
import development_file from "./development-file.ts";

const app = fs.ref(import.meta.dirname).directory;
const run_id = crypto.randomUUID().replaceAll("-", "");
const suffix = run_id.slice(0, 8);
const route_name = `developmenttest${suffix}`;
const routes = app.join("routes", route_name);
const helper_package = `developmenttest.helper${suffix}`;
const helpers = app.join("src", "wasmJsMain", "kotlin", helper_package);
const gradle_properties = app.join("gradle.properties");
const tooling_cid = app.join(".primate-kotlin", `tooling-${suffix}.cid`);
const port = 20_000 + Number.parseInt(suffix, 16) % 30_000;
const origin = `http://127.0.0.1:${port}`;
let output = "";

function source(package_name: string, value: string) {
  return `package developmenttest.${package_name}

import run.primate.Route
import ${helper_package}.value

private var calls = 0

fun main() {
  Route.get {
    calls += 1
    value("${value}") + ":" + calls
  }
}
`;
}

function helper_source(value: string) {
  return `package ${helper_package}

fun value(prefix: String) = prefix + "-${value}"
`;
}

function typescript_source(value: string) {
  return `import route from "primate/route";

export default route({
  get() {
    return "${value}";
  },
});
`;
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  await stream.pipeTo(new WritableStream({
    close() {
      output += decoder.decode();
    },
    write(chunk) {
      output += decoder.decode(chunk, { stream: true });
    },
  }));
}

async function wait_for(
  description: string,
  probe: () => Promise<boolean>,
  attempts = 240,
) {
  let failure: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      if (await probe()) return;
    } catch (error) {
      failure = error;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error(`timed out waiting for ${description}: ${String(failure)}`);
}

async function response(pathname: string) {
  return fetch(new URL(pathname, origin), {
    signal: AbortSignal.timeout(2_000),
  });
}

async function wait_for_body(pathname: string, expected: string) {
  await wait_for(`${pathname} to return ${expected}`, async () => {
    const result = await response(pathname);
    const body = await result.text();
    if (result.status !== 200 || body !== expected) {
      throw new Error(`${pathname} returned ${result.status}: ${body}`);
    }
    return true;
  });
}

async function wait_for_status(pathname: string, expected: number) {
  await wait_for(`${pathname} to return ${expected}`, async () => {
    const result = await response(pathname);
    if (result.status !== expected) {
      throw new Error(
        `${pathname} returned ${result.status}: ${await result.text()}`,
      );
    }
    return true;
  });
}

async function wait_for_modified(file: FileRef, before: number) {
  await wait_for(`${file.path} to be replaced`, async () =>
    await file.modified() !== before);
}

let directories_owned = false;
let gradle_properties_owned = false;
let child: ReturnType<typeof io.spawn> | undefined;
const diagnostic = `DEVELOPMENT_COMPILER_ERROR_${suffix}`;
const timings: string[] = [];
try {
  await development_file.available(gradle_properties);
  await routes.createDirectory({ recursive: false });
  await helpers.createDirectory();
  directories_owned = true;
  const index = routes.join("Index.kt");
  const added = routes.join("Added.kt");
  const renamed = routes.join("Renamed.kt");
  const unrelated = routes.join("Unrelated.ts");
  const helper = helpers.join("Helper.kt");
  const nested_helpers = helpers.join("nested");
  await helper.write(helper_source("helper"));
  await index.write(source("index", "initial"));
  await unrelated.write(typescript_source("unrelated"));

  const cli = app.join("node_modules", "primate", "lib", "bin.js");
  child = io.spawn(runtime.bin, [cli.path, "dev"], {
    cwd: app.path,
    env: {
      ...env.toJSON(),
      HOST: "127.0.0.1",
      PORT: String(port),
      PRIMATE_KOTLIN_TOOLING_CIDFILE: tooling_cid.path,
    },
    stdio: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
    timeout: 600_000,
  });
  const collecting = Promise.all([
    collect(child.stdout),
    collect(child.stderr),
  ]);
  const base = `/${route_name}`;

  try {
    let started = performance.now();
    await wait_for_body(base, "initial-helper:1");
    await wait_for_body(`${base}/unrelated`, "unrelated");
    timings.push(`cold=${Math.round(performance.now() - started)}ms`);
    await new Promise(resolve => setTimeout(resolve, 5_000));
    const starts = output.match(/app url/g)?.length ?? 0;
    if (starts !== 1) {
      throw new Error(`Kotlin development started ${starts} times initially`);
    }
    const wasm = app.join("build", "wasm", "kotlin.wasm");

    started = performance.now();
    let before_kotlin = await wasm.modified();
    await nested_helpers.createDirectory();
    const added_helper = nested_helpers.join("Added.kt");
    await added_helper.write(
      `package ${helper_package}.nested\nfun added() = 1\n`,
    );
    await wait_for_modified(wasm, before_kotlin);
    await wait_for_body(base, "initial-helper:1");
    timings.push(`helper-add=${Math.round(performance.now() - started)}ms`);

    started = performance.now();
    before_kotlin = await wasm.modified();
    const renamed_helper = nested_helpers.join("Renamed.kt");
    await renamed_helper.write(await added_helper.text());
    await added_helper.remove();
    await wait_for_modified(wasm, before_kotlin);
    await wait_for_body(base, "initial-helper:1");
    timings.push(`helper-rename=${Math.round(performance.now() - started)}ms`);

    started = performance.now();
    before_kotlin = await wasm.modified();
    gradle_properties_owned = true;
    await gradle_properties.write("# development input watch test\n");
    await wait_for_modified(wasm, before_kotlin);
    await wait_for_body(base, "initial-helper:1");
    timings.push(`config-add=${Math.round(performance.now() - started)}ms`);
    const before_unrelated = await wasm.modified();
    await unrelated.write(typescript_source("changed"));
    await wait_for_body(`${base}/unrelated`, "changed");
    if (await wasm.modified() !== before_unrelated) {
      throw new Error("unrelated TypeScript edit rebuilt Kotlin");
    }
    await wait_for_body(base, "initial-helper:1");

    for (const [iteration, value] of ["edited-a", "edited-b", "edited"]
      .entries()) {
      started = performance.now();
      await index.write(source("index", value));
      await wait_for_body(base, `${value}-helper:1`);
      timings.push(
        `edit-${iteration + 1}=${Math.round(performance.now() - started)}ms`,
      );
    }

    const cid = (await tooling_cid.text()).trim();
    const killed = await io.run(`podman kill ${cid}`);
    if (!killed.success) {
      throw new Error(`failed to stop Kotlin Tooling helper: ${killed.stderr}`);
    }
    started = performance.now();
    await index.write(source("index", "helper-restarted"));
    await wait_for_body(base, "helper-restarted-helper:1");
    timings.push(
      `helper-restart=${Math.round(performance.now() - started)}ms`,
    );
    await index.write(source("index", "edited"));
    await wait_for_body(base, "edited-helper:1");

    started = performance.now();
    await added.write(source("added", "added"));
    await wait_for_body(`${base}/added`, "added-helper:1");
    await wait_for_body(base, "edited-helper:1");
    timings.push(`add=${Math.round(performance.now() - started)}ms`);

    started = performance.now();
    await renamed.write(source("renamed", "renamed"));
    await added.remove();
    await wait_for_body(`${base}/renamed`, "renamed-helper:1");
    await wait_for_status(`${base}/added`, 404);
    await wait_for_body(base, "edited-helper:1");
    timings.push(`rename=${Math.round(performance.now() - started)}ms`);

    await helper.write(`package ${helper_package}\n${diagnostic}\n`);
    // The pinned verification container buffers esbuild diagnostics until
    // shutdown. Allow the observed compiler failure to finish
    // before correcting the source, then assert the diagnostic after shutdown.
    await new Promise(resolve => setTimeout(resolve, 65_000));

    await helper.write(helper_source("recovered"));
    await wait_for_body(base, "edited-recovered:1");

    await renamed.remove();
    await wait_for_status(`${base}/renamed`, 404);
    await wait_for_body(base, "edited-recovered:1");

    await new Promise(resolve => setTimeout(resolve, 5_000));
    const stable = await response(base);
    if (stable.status !== 200 || await stable.text() !== "edited-recovered:2") {
      throw new Error("Kotlin development build entered a rebuild loop");
    }
  } finally {
    await routes.remove({ recursive: true });
    await helpers.remove({ recursive: true });
    await development_file.remove(
      gradle_properties,
      gradle_properties_owned,
    );
    gradle_properties_owned = false;
    directories_owned = false;
    await wait_for_status(base, 404);
    child.kill("SIGTERM");
    await child.status;
    await collecting;
  }
  if (!output.includes("Kotlin compilation failed")
    || !output.includes(`${helper_package}/Helper.kt:2:1`)) {
    throw new Error("Kotlin compiler diagnostic was not propagated");
  }
} catch (error) {
  throw new Error(`${String(error)}\n${output}`, { cause: error });
} finally {
  child?.kill("SIGTERM");
  if (directories_owned) await routes.remove({ recursive: true });
  if (directories_owned) await helpers.remove({ recursive: true });
  await development_file.remove(gradle_properties, gradle_properties_owned);
  if (await tooling_cid.exists()) await tooling_cid.remove();
}

console.log("Kotlin development hot reload passed");
console.log(`Kotlin development timings: ${timings.join(", ")}`);
