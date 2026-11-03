import type BuildApp from "#build/App";
import type Config from "#config/Config";
import ClientPartitions from "#client/Partitions";
import E from "#errors";
import type Flags from "#Flags";
import location from "#location";
import logger from "#logger";
import type Mode from "#Mode";
import type { Created, Hooks } from "#module/create";
import create from "#module/create";
import type { RequestError } from "#module/RequestError";
import request_frames from "#request/frames";
import type ServeApp from "#serve/App";
import TargetManager from "#target/Manager";
import dict from "@rcompat/dict";
import type { FileRef } from "@rcompat/fs";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import p from "pema";

type Logger = ReturnType<typeof logger>;

export default class App {
  #path: { [K in keyof typeof location]: FileRef } & { build: FileRef };
  #root: FileRef;
  #config: Config;
  #log: Logger;
  #hooks: Hooks = {
    init: [],
    build: [],
    serve: [],
    handle: [],
    route: [],
    log: [],
    error: [],
  };
  #module_names = new Set<string>();
  #kv = new Map<symbol, unknown>();
  #mode: Mode;
  #source_map?: ReturnType<typeof request_frames.load_map>;
  #target: TargetManager;
  #target_name: string;
  #client_partitions: ClientPartitions;

  constructor(root: FileRef, config: Config, flags: typeof Flags.infer) {
    if (Object.values(location).includes(flags.outdir as any)) {
      throw E.app_reserved_directory(flags.outdir);
    }
    this.#root = root;
    this.#config = config;
    this.#client_partitions = new ClientPartitions(config.client);
    for (const module of config.modules) this.module(create(module));
    this.#path = dict.map({
      ...location,
      build: "build",
    }, (_, path) => root.join(path));
    if (flags.outdir.startsWith("/")) {
      this.#path.build = fs.ref(flags.outdir);
    } else {
      this.#path.build = root.join(flags.outdir);
    }
    this.#mode = flags.mode;
    this.#target = new TargetManager(this);
    this.#target_name = flags.target;
    this.#log = logger(flags.log, this.#hooks.log);
  }

  get log() {
    return this.#log;
  }

  async init() {
    for (const hook of this.#hooks.init) await hook(this);

    this.#target.set(this.#target_name);

    return this;
  }

  module(created: Created) {
    if (this.#module_names.has(created.name)) {
      throw E.app_duplicate_module(created.name);
    }
    this.#module_names.add(created.name);
    this.#hooks.init.push(...created.hooks.init);
    this.#hooks.build.push(...created.hooks.build);
    this.#hooks.serve.push(...created.hooks.serve);
    this.#hooks.handle.push(...created.hooks.handle);
    this.#hooks.route.push(...created.hooks.route);
    this.#hooks.log.push(...created.hooks.log);
    this.#hooks.error.push(...created.hooks.error);
  }

  async build_hooks(app: BuildApp) {
    for (const hook of this.#hooks.build) await hook(app);

    return app;
  }

  async serve_hooks(app: ServeApp) {
    for (const hook of this.#hooks.serve) await hook(app);

    return app;
  }

  get handle_hooks() {
    return [...this.#hooks.handle];
  }

  get route_hooks() {
    return [...this.#hooks.route];
  }

  /** Runs error observers without allowing them to affect the response. */
  async observe_error(error: Omit<RequestError, "frames">) {
    if (this.#hooks.error.length === 0) return;
    let frames: RequestError["frames"] = [];
    try {
      const stack = request_frames.error_stack(error.cause);
      if (is.defined(stack)) {
        const generated = this.#path.build.join("server.js").path;
        const map_file = `${generated}.map`;
        const map = this.#mode === "production"
          ? await (this.#source_map ??= request_frames.load_map(map_file))
          : undefined;
        frames = request_frames.map_stack(stack, {
          generated,
          map,
          map_file,
          root: this.#root.path,
        });
      }
    } catch {
      // Mapping is observational and must never affect the error response.
    }
    const observed = { ...error, frames };
    for (const hook of this.#hooks.error) {
      try {
        await hook(observed);
      } catch (failure) {
        // Logging hooks are application code and must not escape this guard.
        try {
          this.log.error(failure);
        } catch {
          // An observer and its failure logger are both isolated.
        }
      }
    }
  }

  get location() {
    return { ...location };
  }

  get target() {
    return this.#target;
  }

  get client_partitions() {
    return this.#client_partitions;
  }

  get root() {
    return this.#root;
  }

  get path() {
    return this.#path;
  }

  get mode() {
    return this.#mode;
  }

  get secure() {
    const ssl = this.config("http.ssl");

    return is.defined(ssl.key) && is.defined(ssl.cert);
  }

  get url() {
    const { host, port } = this.config("http");
    return `http${this.secure ? "s" : ""}://${host}:${port}`;
  }

  get livereload() {
    const {
      host = this.config("http.host"),
      port = p.uint.port().parse(this.config("http.port") - 1),
    } = this.config("livereload");

    return { host, port };
  }

  get<T>(key: symbol) {
    return this.#kv.get(key) as T;
  }

  set(key: symbol, value: unknown) {
    this.#kv.set(key, value);
  }

  config<P extends string>(path: P) {
    return dict.get(this.#config, path);
  }

  runpath(...directories: string[]): FileRef {
    return this.#path.build.join(...directories);
  }
}
