import E from "#route/file-router-errors";
import FileRouterNode from "#route/FileRouterNode";
import dict from "@rcompat/dict";
import fs from "@rcompat/fs";

type Config = {
  directory?: string;
  extensions: string[];
  specials: Record<string, { recursive: boolean }>;
};

const defaults: Config = {
  directory: undefined,
  extensions: [".js"],
  specials: {},
};

export default class FileRouter {
  #root: FileRouterNode;
  #config: Config;

  constructor(config: Partial<Config>) {
    this.#config = dict.override(defaults, config);
    FileRouterNode.config = { specials: this.#config.specials };
    this.#root = new FileRouterNode(null, "$");
  }

  #add(node: FileRouterNode, parts: string[], path: string) {
    const names = parts.filter(part => part.startsWith("["))
      .map(part => part.replace(/\[|\]|\.{3}/gu, ""));
    const seen = new Set<string>();
    for (const name of names) {
      if (seen.has(name)) throw E.double_param(name);
      seen.add(name);
    }
    const [first, ...rest] = parts;
    if (parts.length === 1) node.filed(first, path);
    else this.#add(node.interim(first), rest, path);
  }

  #normalize(pathname: string) {
    const deslashed = pathname.replace(/\/{2,}/gu, "/");
    const detrailed = deslashed !== "/" && deslashed.endsWith("/")
      ? deslashed.slice(0, -1)
      : deslashed;
    const segments = detrailed.split("/").filter(Boolean);
    return segments.at(-1) === "index" && segments.at(-2) !== "index"
      ? segments.slice(0, -1)
      : segments;
  }

  match(request: Request) {
    const segments = this.#normalize(new URL(request.url).pathname);
    const exact = this.#root.match(segments);
    if (exact !== undefined) return exact;
    const index = this.#root.match([...segments, "index"], {}, false);
    if (index?.segment === "index") return index;
  }

  init(objects: string[]) {
    for (const path of objects.toSorted((a, b) => a.localeCompare(b))) {
      this.#add(this.#root, fs.webpath(path).split("/"), path);
    }
    this.#root.check(node => {
      node.unique();
      const dynamics = node.dynamics();
      const catches = dynamics.filter(dynamic => dynamic.catch);
      const rests = dynamics.filter(dynamic => dynamic.rest);
      if (catches.length > 1) throw E.double_route(catches[1].segment);
      if (rests.length > 1) throw E.double_route(rests[1].segment);
      for (const dynamic of dynamics) {
        if (dynamic.optional && !dynamic.leaf) {
          throw E.optional_route(dynamic.segment);
        }
        if (dynamic.rest && !dynamic.leaf) {
          throw E.rest_route(dynamic.segment);
        }
      }
      return true;
    });
    return this;
  }

  async load() {
    const { directory, extensions } = this.#config;
    const escaped = extensions.map(extension => extension.replace(".", "\\."));
    const filter = new RegExp(`^.*(${escaped.join("|")})$`, "u");
    const files = directory === undefined
      ? []
      : await fs.files(directory, { filter, recursive: true });
    return this.init(files.map(file => `${file}`.replace(directory!, "")
      .slice(1, -file.extension.length)));
  }

  all() {
    return this.#root.flatten();
  }

  depth(special: string) {
    return this.#root.max(node => node.specials()
      .some(({ segment }) => segment.slice(1) === special));
  }

  static init(config: Partial<Config>, objects: string[]) {
    return new FileRouter(config).init(objects);
  }

  static load(config: Partial<Config>) {
    return new FileRouter(config).load();
  }
}
