import E from "#errors";
import type { Input } from "#module";
import module from "#module";
import type { BuildApp, Module } from "@primate/core";
import server from "@primate/core/server";
import env from "@rcompat/env";
import errors from "@rcompat/error";
import type { FileRef } from "@rcompat/fs";
import io from "@rcompat/io";
import type { RunOptions } from "@rcompat/io";
import is from "@rcompat/is";

const COMMAND = await io.which("go");

async function execute(command: string, options?: RunOptions) {
  const result = await io.run(command, options);
  if (!result.success) throw new Error(result.stderr);
  return result.stdout;
}

const ENV = {
  GOARCH: "wasm",
  GOCACHE: (await execute(`${COMMAND} env GOCACHE`, {}))
    .replaceAll("\n", ""),
  GOOS: "js",
  HOME: env.get("HOME"),
};
const REPO = "github.com/primate-run/go";
const [MAJOR, MINOR] = server.TAG.split(".").map(Number);

async function staging(directory: FileRef): Promise<FileRef> {
  for (;;) {
    const candidate = directory.join(`.primate-${crypto.randomUUID()}`);
    try {
      await candidate.createDirectory({ recursive: false });
      return candidate;
    } catch (error) {
      if (!await candidate.exists()) throw error;
    }
  }
}

async function compile(wasm: FileRef, go: FileRef) {
  const stage = await staging(go.directory);
  const source = stage.join("route.go");
  const output = stage.join("route.wasm");
  try {
    await go.copy(source);
    await execute(`${COMMAND} build -o ${output.name} ${source.name}`, {
      cwd: stage.path,
      env: ENV,
    });
    await output.copy(wasm);
  } finally {
    await stage.remove({ recursive: true });
  }
}

function postlude(app: BuildApp, code: string, route_id: string) {
  if (!code.includes(`${REPO}/route`)) {
    app.log.warn`Go file does not import ${REPO}, skipping route registration`;
    return code;
  }

  return `${code}
func main() {
    route.Commit("${route_id}")
    select{}
}`;
}

async function check_version(app: BuildApp) {
  try {
    const version = (await execute(
      `go list -m -f '{{.Version}}' ${REPO}`,
      { cwd: app.root.path },
    )).trim();

    const version_match = version.match(/^v?(\d+)\.(\d+)\.(\d+)/);
    if (is.nullish(version_match)) throw E.invalid_version_format(version);

    const [, major, minor] = (version_match as RegExpMatchArray).map(Number);

    if (major !== MAJOR || minor !== MINOR) {
      throw E.version_not_in_range(version, server.TAG);
    }

    app.log.info`using ${REPO} package v${major}.${minor}.x`;
  } catch (error) {
    if (errors.CodeError.is(error)) throw error;
    const command = `go get ${REPO}@v${server.TAG}.0`;
    throw E.dependency_not_found(REPO, command);
  }
}

function wrap(route_id: string) {
  return `
    import route from "primate/route";
    import wrapper from "@primate/go/wrapper";
    import bytes from "app:wasm/${route_id}.wasm" with { type: "bytes" };
    import app from "$:app";
    import session from "app:config:session";
    const handlers = await wrapper(bytes, ${JSON.stringify(route_id)}, {
      i18n: app.i18n, session,
    });
    export default route(handlers);
  `;
}

function default_module(input: Input = {}): Module {
  const { extension = module.extension } = module.schema.parse(input);

  return {
    name: module.name,

    setup({ onBuild }) {
      onBuild(async app => {
        await check_version(app);
        app.register(module.name, {
          type: "backend",
          extensions: [extension],
          async onLoad(route) {
            const relative = route.relativeTo(app.path.routes);
            const route_id = relative.slice(0, -route.extension.length);

            const build_file = app.runpath("wasm", `${route_id}.go`);
            await build_file.directory.createDirectory();
            await build_file.write(postlude(app, await route.text(), route_id));

            const wasm = app.runpath("wasm", `${route_id}.wasm`);
            try {
              const path = route.relativeTo(app.root);
              app.log.info`compiling ${path} to WebAssembly`;
              await default_module.compile(wasm, build_file);
            } catch (error) {
              throw E.backend_error(route, error as Error);
            }

            await build_file.remove();

            return wrap(route_id);
          },
        });
      });
    },
  };
}

default_module.compile = compile;

export default default_module;
