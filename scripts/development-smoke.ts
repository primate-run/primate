import fs from "@rcompat/fs";
import io from "@rcompat/io";
import runtime from "@rcompat/runtime";

type Manifest = {
  version: string;
};

const root = fs.ref(import.meta.dirname).directory;
const run_id = crypto.randomUUID();
const temporary = root.directory.join(
  `.primate-development-smoke-${runtime.name}-${run_id}`,
);
const artifacts = temporary.join("artifacts");
const app = temporary.join("app");
const port = 20_000 + Number.parseInt(run_id.slice(0, 8), 16) % 30_000;
const origin = `http://127.0.0.1:${port}`;

async function with_owned_directory<T>(
  directory: typeof root,
  action: () => Promise<T>,
) {
  let owned = false;
  try {
    await directory.createDirectory({ recursive: false });
    owned = true;
    return await action();
  } finally {
    if (owned) await directory.remove({ recursive: true });
  }
}

async function run(command: string, cwd = root.path) {
  const result = await io.run(command, { cwd });
  if (!result.success) {
    throw new Error(
      `command failed: ${command}\n${result.stdout}${result.stderr}`,
    );
  }
  return result.stdout.trim();
}

async function package_version(name: string) {
  const manifest = await root.join("packages", name, "package.json")
    .json<Manifest>();
  return manifest.version;
}

async function write_consumer() {
  const versions = {
    core: await package_version("core"),
    pema: await package_version("pema"),
    primate: await package_version("primate"),
  };
  const artifact = (name: string, version: string) =>
    `file:${artifacts.join(`${name}-${version}.tgz`).path}`;
  const core = artifact("primate-core", versions.core);
  const pema = artifact("pema", versions.pema);

  await app.join("package.json").writeJSON({
    name: "primate-development-smoke",
    private: true,
    type: "module",
    dependencies: {
      "@primate/core": core,
      pema,
      primate: artifact("primate", versions.primate),
    },
    overrides: {
      "@primate/core": core,
      pema,
    },
  });
  await app.join("config/app.ts").write(`
import config from "primate/config";

export default config({
  entrypoints: {
    custom: "app.ts",
    styles: "app.css",
  },
  http: {
    host: "127.0.0.1",
    port: ${port},
  },
});
`);
  await app.join("routes/index.ts").write(`
import route from "primate/route";

export default route({
  get() {
    return "fresh development smoke";
  },
});
`);
  await app.join("client/app.ts").write(
    `globalThis.document.body.dataset.smoke = "ready";\n`,
  );
  await app.join("client/app.css").write("body { color: green; }\n");
  await app.join("static/smoke.txt").write("static smoke\n");

  return versions;
}

async function install() {
  const lockfiles = ["bun.lock", "bun.lockb", "package-lock.json"];
  for (const lockfile of lockfiles) {
    if (await app.join(lockfile).exists()) {
      throw new Error(`fresh consumer unexpectedly contains ${lockfile}`);
    }
  }

  const command = runtime.name === "bun"
    ? "bun install"
    : "npm install --no-audit --no-fund";
  await run(command, app.path);
}

async function read_stream(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let output = "";
  for await (const chunk of stream) output += decoder.decode(chunk);
  return output + decoder.decode();
}

async function wait_for_server() {
  let failure: unknown;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      return await fetch(origin, { signal: AbortSignal.timeout(1_000) });
    } catch (error) {
      failure = error;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error(`development server did not start: ${String(failure)}`);
}

async function request(pathname: string, expected?: string) {
  const response = await fetch(new URL(pathname, origin));
  const body = await response.text();
  if (response.status !== 200) {
    throw new Error(`${pathname} returned ${response.status}: ${body}`);
  }
  if (expected !== undefined && body !== expected) {
    throw new Error(`${pathname} returned unexpected content: ${body}`);
  }
  if (body.length === 0) throw new Error(`${pathname} returned an empty body`);
}

async function smoke() {
  if (runtime.name !== "node" && runtime.name !== "bun") {
    throw new Error(`unsupported smoke runtime: ${runtime.name}`);
  }

  return with_owned_directory(temporary, async () => {
    await artifacts.createDirectory();
    await app.createDirectory();
    const versions = await write_consumer();
    const pack = [
      "flog pack",
      "--workspace primate",
      "--workspace @primate/core",
      "--workspace pema",
      `--destination ${JSON.stringify(artifacts.path)}`,
    ].join(" ");
    await run(pack);
    await install();

    const fs_manifest = await app.join(
      "node_modules/@rcompat/fs/package.json",
    ).json<Manifest>();
    const runtime_version = await run(
      `${JSON.stringify(runtime.bin)} --version`,
      app.path,
    );
    console.log(
      `smoke runtime ${runtime.name} ${runtime_version}; `
        + `primate ${versions.primate}; @rcompat/fs ${fs_manifest.version}`,
    );

    const cli = app.join("node_modules/primate/lib/bin.js");
    const child = io.spawn(runtime.bin, [cli.path, "dev"], {
      cwd: app.path,
      stdio: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
      timeout: 30_000,
    });
    const output = Promise.all([
      read_stream(child.stdout),
      read_stream(child.stderr),
    ]).then(parts => parts.join(""));

    try {
      const page = await wait_for_server();
      const body = await page.text();
      if (page.status !== 200) {
        throw new Error(`/ returned ${page.status}: ${body}`);
      }
      if (body !== "fresh development smoke") {
        throw new Error(`/ returned unexpected content: ${body}`);
      }

      const client = app.join("build/client");
      const assets = (await client.files({ recursive: true }))
        .filter(file => file.extension === ".css" || file.extension === ".js");
      if (!assets.some(file => file.extension === ".css")) {
        throw new Error("development build emitted no CSS asset");
      }
      if (!assets.some(file => file.extension === ".js")) {
        throw new Error("development build emitted no JavaScript asset");
      }
      for (const asset of assets) {
        await request(`/${asset.relativeTo(client).replaceAll("\\", "/")}`);
      }
      await request("/smoke.txt", "static smoke\n");
    } catch (error) {
      child.kill("SIGTERM");
      throw new Error(`${String(error)}\n${await output}`, { cause: error });
    } finally {
      child.kill("SIGTERM");
      await child.status;
    }

    console.log("fresh-install development smoke passed");
  });
}

async function isolation_check() {
  const guard = root.directory.join(
    `.primate-development-smoke-guard-${crypto.randomUUID()}`,
  );
  const marker = guard.join("untouched.txt");
  await with_owned_directory(guard, async () => {
    await marker.write("preserve me\n");
    const sibling = guard.sibling(
      `.primate-development-smoke-probe-${crypto.randomUUID()}`,
    );
    await with_owned_directory(sibling, async () => {
      await sibling.join("owned.txt").write("remove me\n");
    });
    if (!await marker.exists() || await marker.text() !== "preserve me\n") {
      throw new Error("smoke cleanup modified a pre-existing sibling");
    }
  });
  console.log("smoke cleanup isolation passed");
}

if (runtime.args.includes("--isolation-check")) await isolation_check();
else await smoke();
