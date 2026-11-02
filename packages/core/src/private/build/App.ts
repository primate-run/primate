import App from "#App";
import build from "#build/hook";
import type { Loader } from "#build/Loader";
import type { Sidecar } from "#build/sidecar";
import validate_sidecar from "#build/sidecar";
import type { ClientPartition } from "#client/Partitions";
import E from "#errors";
import resolve_paths from "#paths";
import type ServeApp from "#serve/App";
import s_layout_depth from "#symbol/layout-depth";
import type { FileRef } from "@rcompat/fs";
import type { Dict, UnknownFunction } from "@rcompat/type";
import is from "@rcompat/is";
import type { Plugin } from "esbuild";

type PluginType = "server" | "client";
type ClientPlugin = (partition: ClientPartition) => Plugin;
type ExtensionQuery = "backend" | "frontend" | "bundler";

type Frontend = Loader<"frontend">;
type Backend = Loader<"backend">;

function is_frontend(loader: Loader): loader is Frontend {
  return loader.type === "frontend";
}

function is_backend(loader: Loader): loader is Backend {
  return loader.type === "backend";
}

export default class BuildApp extends App {
  #loaders: Map<string, Loader> = new Map([
    ["javascript", {
      type: "backend",
      extensions: [".js"],
      onLoad: file => file.text(),
    }],
    ["typescript", {
      type: "backend",
      extensions: [".ts"],
      onLoad: file => file.text(),
    }],
  ]);
  #conditions = new Set<string>();
  #postbuild: ((app: BuildApp) => void | Promise<void>)[] = [];
  #roots: Dict<string> = {};
  #id = crypto.randomUUID().slice(0, 8);
  #session_active = false;
  #paths!: Dict<string[]>;
  #plugins: { type: PluginType; plugin: Plugin | ClientPlugin }[] = [];
  #entrypoint_imports: string[] = [];
  #client_entrypoints: Dict<string> = {};
  #client_imports: Dict<string[]> = {};
  #sidecars = new Map<string, FileRef>();

  async buildInit() {
    this.#paths = await resolve_paths(this);

    await build(this);
  }

  get id() {
    return this.#id;
  }

  get paths() {
    return this.#paths;
  }

  get conditions() {
    return this.#conditions;
  }

  backends() {
    return new Map([...this.#loaders.entries()]
      .filter((entry): entry is [string, Loader<"backend">] =>
        is_backend(entry[1])));
  }

  frontends(options: { client?: boolean } = {}) {
    return new Map([...this.#loaders.entries()]
      .filter((entry): entry is [string, Loader<"frontend">] =>
        is_frontend(entry[1]))
      .filter(([, frontend]) => is.undefined(options.client) ||
        frontend.client === options.client));
  }

  register(name: string, loader: Loader) {
    const extensions = new Set(loader.extensions);
    for (const [existing_name, existing] of this.#loaders) {
      if (existing_name === name) continue;
      const duplicate = existing.extensions.find(extension =>
        extensions.has(extension));
      if (is.defined(duplicate)) throw E.view_duplicate_extension(duplicate);
    }
    this.#loaders.set(name, loader);
  }

  extensions(query: ExtensionQuery, options: { client?: boolean } = {}) {
    if (query === "backend") {
      return [...this.backends().values()].flatMap(backend =>
        backend.extensions);
    }
    if (query === "frontend") {
      return [...this.frontends(options).values()]
        .flatMap(frontend => frontend.extensions);
    }

    return [".json", ...this.#loaders.values()
      .flatMap(loader => loader.extensions)];
  }

  addRoot(name: string, source: string) {
    this.#roots[name] = source;
  }

  get roots() {
    return this.#roots;
  }

  plugin(type: "server", plugin: Plugin): void;
  plugin(type: "client", plugin: Plugin | ClientPlugin): void;
  plugin(type: PluginType, plugin: Plugin | ClientPlugin) {
    this.#plugins.push({ type, plugin });
  }

  plugins(type: "server"): Plugin[];
  plugins(type: "client", partition: ClientPartition): Plugin[];
  plugins(type: PluginType, partition?: ClientPartition) {
    return this.#plugins
      .filter(plugin => plugin.type === type)
      .map(({ plugin }) => is.function(plugin)
        ? (plugin as UnknownFunction)(partition!)
        : plugin);
  }

  entrypoint(code: string) {
    this.#entrypoint_imports.push(code);
  }

  get entrypoints() {
    return this.#entrypoint_imports.join("\n");
  }

  get client_entrypoints() {
    return this.#client_entrypoints;
  }

  set client_entrypoints(entrypoints: Dict<string>) {
    this.#client_entrypoints = entrypoints;
  }

  get client_imports() {
    return this.#client_imports;
  }

  set client_imports(imports: Dict<string[]>) {
    this.#client_imports = imports;
  }

  load(file: FileRef) {
    return [...this.#loaders.values()]
      .flatMap(loader => loader.extensions.map(extension => ({
        extension,
        loader,
      })))
      .toSorted((a, b) => a.extension.length > b.extension.length ? -1 : 1)
      .find(({ extension }) => file.path.endsWith(extension))
      ?.loader
      ;
  }

  done(fn: (app: BuildApp) => void | Promise<void>) {
    this.#postbuild.push(fn);
  }

  sidecar({ source, destination }: Sidecar) {
    if (!validate_sidecar(destination)) {
      throw E.build_sidecar_destination_invalid(destination);
    }
    const existing = this.#sidecars.get(destination);
    if (is.defined(existing) && existing.path !== source.path) {
      throw E.build_sidecar_conflict(destination);
    }
    this.#sidecars.set(destination, source);
  }

  get sidecars(): Sidecar[] {
    return [...this.#sidecars.entries()]
      .map(([destination, source]) => ({ source, destination }));
  }

  async cleanup() {
    for (const postbuild of this.#postbuild) {
      await postbuild(this);
    }
  }

  basename(file: FileRef, directory: FileRef) {
    const relative = file.relativeTo(directory);
    const extensions = this.extensions("bundler")
      .toSorted((a, b) => a.length > b.length ? -1 : 1);
    for (const extension of extensions) {
      if (relative.endsWith(extension)) {
        return relative.slice(0, -extension.length);
      }
    }
    return file.bare().relativeTo(directory);
  }

  depth(): number {
    return this.get<number>(s_layout_depth);
  }

  get session_active() {
    return this.#session_active;
  }

  set session_active(active: boolean) {
    this.#session_active = active;
  }

  async serve(): Promise<ServeApp> {
    return this.root.join("build/server.js").import("default");
  }

  async test(): Promise<ServeApp> {
    return this.path.build.join("test.js").import("default");
  }
}
