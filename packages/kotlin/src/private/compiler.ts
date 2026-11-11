import type { BuildApp } from "@primate/core";
import type { FileRef } from "@rcompat/fs";
import io from "@rcompat/io";
import is from "@rcompat/is";

type CompilerOptions = {
  artifacts: string;
  bootstrap: string;
  command: string;
  extension: string;
  inputs: string[];
};

type CompileResult = {
  stderr: string;
  stdout: string;
  success: boolean;
};

type Runner = () => Promise<CompileResult>;

type Artifacts = {
  builtins: FileRef;
  imports: FileRef;
  wasm: FileRef;
};

type KotlinRoute = {
  packageName: string;
  scope: string;
};

type Prepared = {
  routes: number;
  signature: string;
  source: string;
  watchDirs: string[];
  watchFiles: string[];
};

function within(path: string, directory: string) {
  return path === directory || path.startsWith(`${directory}/`);
}

function excluded(path: string, directories: FileRef[]) {
  return directories.some(directory => within(path, directory.path));
}

async function existing_parent(input: FileRef) {
  let parent = input.directory;
  while (!await parent.exists() && parent.directory.path !== parent.path) {
    parent = parent.directory;
  }
  return parent;
}

function scope(file: FileRef, routes: FileRef) {
  const relative = file.relativeTo(routes).replace(/\.kt$/, "");
  const segments = relative.split("/");
  if (segments.at(-1)?.toLowerCase() === "index"
    && segments.at(-2)?.toLowerCase() !== "index") {
    segments.pop();
  }
  return `/${segments.join("/").toLowerCase()}`;
}

function package_name(contents: string, filename: string) {
  const declaration = contents
    .match(/^\s*package\s+([^\s;]+)\s*;?\s*(?:\/\/.*)?$/m);
  if (is.null(declaration)) {
    throw new Error(`${filename}: Kotlin routes must declare a package`);
  }
  return declaration[1];
}

async function route(file: FileRef, routes: FileRef): Promise<KotlinRoute> {
  return {
    packageName: package_name(await file.text(), file.path),
    scope: scope(file, routes),
  };
}

function source(routes: KotlinRoute[]) {
  const imports = routes.map(({ packageName }, index) =>
    `import ${packageName}.main as route${index}`).sort().join("\n");
  const registrations = routes.map(({ scope: routeScope }, index) => `
    Route.scope(${JSON.stringify(routeScope)})
    route${index}()`,
  ).join("");
  return "@file:OptIn(ExperimentalJsExport::class, "
    + `ExperimentalWasmJsInterop::class)

package run.primate.generated

import run.primate.Route
import run.primate.internal.Bridge
import run.primate.internal.HostRequest
import run.primate.internal.HostSSESource
import run.primate.internal.HostWebSocket
import kotlin.js.Promise
${imports}

private val bridge =
  Bridge {${registrations}
  }

@JsExport
fun registry(path: String): String = bridge.registry(path)

@JsExport
fun bootstrapCount(): Int = bridge.bootstrapCount()

@JsExport
fun dispatch(
  method: String,
  path: String,
  host: HostRequest,
): Promise<JsString> = bridge.dispatch(method, path, host)

@JsExport
fun sseStart(
  id: Int,
  source: HostSSESource,
) = bridge.sseStart(id, source)

@JsExport
fun sseClose(id: Int) = bridge.sseClose(id)

@JsExport
fun wsOpen(
  id: Int,
  socket: HostWebSocket,
) = bridge.wsOpen(id, socket)

@JsExport
fun wsMessage(
  id: Int,
  socket: HostWebSocket,
  message: String,
  binary: Boolean,
) = bridge.wsMessage(id, socket, message, binary)

@JsExport
fun wsClose(
  id: Int,
  socket: HostWebSocket,
  code: Int,
  reason: String,
) = bridge.wsClose(id, socket, code, reason)

@JsExport
fun wsDiscard(id: Int) = bridge.wsDiscard(id)
`;
}

async function write(file: FileRef, contents: string) {
  await file.directory.createDirectory();
  if (await file.exists() && await file.text() === contents) return;
  await file.write(contents);
}

function one(files: FileRef[], suffix: string) {
  const matches = files.filter(file => file.name.endsWith(suffix));
  if (matches.length !== 1) {
    throw new Error(
      "Kotlin compiler produced "
        + `${matches.length} ${suffix} artifacts; expected 1`,
    );
  }
  return matches[0];
}

async function discover(directory: FileRef): Promise<Artifacts> {
  if (!await directory.exists()) {
    throw new Error(
      `Kotlin artifact directory does not exist: ${directory.path}`,
    );
  }
  const files = await directory.files({ recursive: true });
  return {
    builtins: one(files, ".js-builtins.mjs"),
    imports: one(files, ".import-object.mjs"),
    wasm: one(files, ".wasm"),
  };
}

async function prepare(
  app: Pick<BuildApp, "path" | "root">,
  options: CompilerOptions,
): Promise<Prepared> {
  const routeFiles = (await app.path.routes.files({ recursive: true }))
    .filter(file => file.extension === options.extension)
    .sort((left, right) => left.path.localeCompare(right.path));
  const roots = options.inputs.map(input => app.root.join(input));
  const types = await Promise.all(roots.map(input => input.type()));
  const excludedDirectories = [
    app.root.join(options.artifacts),
    app.root.join(".gradle"),
    app.root.join(".primate"),
    app.root.join(".primate-kotlin"),
    app.root.join("build"),
    ...roots.filter(root => root.name === "buildSrc")
      .flatMap(root => [root.join(".gradle"), root.join("build")]),
  ];
  const routeDirs = await app.path.routes.dirs({ recursive: true });
  const watchDirs = [app.path.routes, ...routeDirs];
  const extraFiles = (await Promise.all(roots.map(async (input, index) => {
    const type = types[index];
    if (type === "directory") {
      watchDirs.push(input, ...await input.dirs({ recursive: true }));
      return input.files({ recursive: true });
    }
    if (is.null(type)) watchDirs.push(await existing_parent(input));
    return type === "file" ? [input] : [];
  }))).flat();
  const bootstrap = app.root.join(options.bootstrap).path;
  const files = [...new Map([...routeFiles, ...extraFiles]
    .filter(file => file.path !== bootstrap
      && !excluded(file.path, excludedDirectories))
    .map(file => [file.path, file])).values()]
    .sort((left, right) => left.path.localeCompare(right.path));
  const [routes, hashes] = await Promise.all([
    Promise.all(routeFiles.map(file => route(file, app.path.routes))),
    Promise.all(files.map(async file => [
      file.relativeTo(app.root),
      await file.hash(),
    ])),
  ]);
  return {
    routes: routes.length,
    signature: hashes.flat().join(":"),
    source: source(routes),
    watchDirs: [...new Set(watchDirs
      .filter(directory => !excluded(directory.path, excludedDirectories))
      .map(directory => directory.path))].sort(),
    watchFiles: files.map(file => file.path),
  };
}

async function compile(
  app: BuildApp,
  options: CompilerOptions,
  input?: Prepared,
  runner?: Runner,
) {
  const prepared = input ?? await prepare(app, options);
  await write(app.root.join(options.bootstrap), prepared.source);

  const result = await (runner?.()
    ?? io.run(options.command, { cwd: app.root.path }));
  if (!result.success) {
    const stderr = result.stderr.trim();
    const diagnostics = stderr === "" ? result.stdout.trim() : stderr;
    throw new Error(`Kotlin compilation failed\n${diagnostics}`);
  }
  return discover(app.root.join(options.artifacts));
}

const compiler = { compile, package_name, prepare, scope, source };

export type {
  Artifacts,
  CompilerOptions,
  CompileResult,
  KotlinRoute,
  Prepared,
  Runner,
};
export default compiler;
