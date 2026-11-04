import E from "#route/file-router-errors";
import canonical from "#route/canonical";
import FileRouterNode from "#route/FileRouterNode";
import group from "#route/group";
import dict from "@rcompat/dict";
import fs from "@rcompat/fs";
import is from "@rcompat/is";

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

type RoutePattern = {
  maximum: number;
  minimum: number;
  prefix: string[];
};
type RouteCandidate = {
  grouped: boolean;
  path: string;
  source: string;
  pattern: RoutePattern;
};

function route_pattern(path: string): RoutePattern | undefined {
  const segments = group.route_path(path).split("/").filter(Boolean);
  if (segments.at(-1) === "index" && segments.at(-2) !== "index") {
    segments.pop();
  }
  const terminal = segments.at(-1);
  if (segments.slice(0, -1).some(segment => segment.startsWith("[[")
    || segment.startsWith("[..."))) {
    return undefined;
  }
  if (terminal?.startsWith("[[...") === true) {
    return {
      maximum: Infinity,
      minimum: segments.length - 1,
      prefix: segments.slice(0, -1),
    };
  }
  if (terminal?.startsWith("[...") === true) {
    return {
      maximum: Infinity,
      minimum: segments.length,
      prefix: segments.slice(0, -1),
    };
  }
  if (terminal?.startsWith("[[") === true) {
    return {
      maximum: segments.length,
      minimum: segments.length - 1,
      prefix: segments.slice(0, -1),
    };
  }
  return {
    maximum: segments.length,
    minimum: segments.length,
    prefix: segments,
  };
}

const is_dynamic_segment = (segment: string) => segment.startsWith("[");

function patterns_overlap(left: RoutePattern, right: RoutePattern) {
  const length = Math.max(left.minimum, right.minimum);
  if (length > Math.min(left.maximum, right.maximum)) return false;
  for (let index = 0; index < length; index++) {
    const a = left.prefix.at(index);
    const b = right.prefix.at(index);
    if (is.defined(a) && is.defined(b)
      && !is_dynamic_segment(a) && !is_dynamic_segment(b) && a !== b) {
      return false;
    }
  }
  return true;
}

export default class FileRouter {
  #root: FileRouterNode;
  #config: Config;

  constructor(config: Partial<Config>) {
    this.#config = dict.override(defaults, config);
    FileRouterNode.config = { specials: this.#config.specials };
    this.#root = new FileRouterNode(null, "$");
  }

  #add(node: FileRouterNode, parts: string[], path: string, source: string) {
    const names = parts.filter(part => part.startsWith("["))
      .map(part => part.replace(/\[|\]|\.{3}/gu, ""));
    const seen = new Set<string>();
    for (const name of names) {
      const key = canonical(name);
      if (seen.has(key)) throw E.double_param(key);
      seen.add(key);
    }
    const [first, ...rest] = parts;
    if (parts.length === 1) node.filed(first, path, source);
    else this.#add(node.interim(first), rest, path, source);
  }

  #normalize(pathname: string) {
    const deslashed = pathname.replace(/\/{2,}/gu, "/");
    const detrailed = deslashed !== "/" && deslashed.endsWith("/")
      ? deslashed.slice(0, -1)
      : deslashed;
    const segments = detrailed.split("/").filter(Boolean);
    return segments;
  }

  match(request: Request) {
    const segments = this.#normalize(new URL(request.url).pathname);
    const exact = this.#root.match(segments);
    if (is.defined(exact)) {
      return { ...exact, route: group.route_id(exact.path) };
    }
    // Resolve a trailing index as an alias only after giving dynamic routes
    // the original segment (and its original casing) a chance to match.
    if (canonical(segments.at(-1) ?? "") === "index"
      && canonical(segments.at(-2) ?? "") !== "index") {
      const alias = this.#root.match(segments.slice(0, -1));
      if (is.defined(alias)) {
        return { ...alias, route: group.route_id(alias.path) };
      }
    }
    const index = this.#root.match([...segments, "index"], {}, false);
    if (index?.segment === "index") {
      return { ...index, route: group.route_id(index.path) };
    }
  }

  init(objects: string[], sources: string[] = objects) {
    const routes: RouteCandidate[] = [];
    for (const [index, path] of objects.entries()) {
      const parts = fs.webpath(path).split("/");
      for (const part of parts) {
        if (group.resembles_route_group(part) && !group.is_route_group(part)) {
          throw E.invalid_group(part);
        }
      }
      if (parts.at(-1)?.startsWith("+") === true) continue;
      const pattern = route_pattern(path);
      if (is.defined(pattern)) {
        routes.push({
          grouped: is.defined(group.route_group(path)),
          path,
          source: sources[index],
          pattern,
        });
      }
    }
    routes.sort((a, b) => a.source < b.source ? -1
      : a.source > b.source ? 1 : 0);
    for (let index = 0; index < routes.length; index++) {
      const route = routes[index];
      const conflicts = routes.filter((candidate, candidate_index) =>
        candidate_index !== index
        && (route.grouped || candidate.grouped)
        && patterns_overlap(route.pattern, candidate.pattern));
      if (conflicts.length > 0) {
        const files = [route.source, ...conflicts.map(({ source }) => source)]
          .toSorted();
        throw E.group_collision(group.route_key(route.path), files);
      }
    }
    for (const { path, source } of objects.map((object, index) => ({
      path: object, source: sources[index],
    })).toSorted((a, b) => a.source < b.source ? -1
      : a.source > b.source ? 1 : 0)) {
      this.#add(this.#root, fs.webpath(path).split("/"), path, source);
    }
    this.#root.check(node => {
      node.unique();
      const dynamics = node.dynamics();
      const catches = dynamics.filter(dynamic => dynamic.catch);
      const rests = dynamics.filter(dynamic => dynamic.rest);
      if (catches.length > 1) {
        throw E.double_route(catches[1].route,
          catches.flatMap(child => child.sources()).toSorted());
      }
      if (rests.length > 1) {
        throw E.double_route(rests[1].route,
          rests.flatMap(child => child.sources()).toSorted());
      }
      for (const dynamic of dynamics) {
        if (dynamic.optional && !dynamic.leaf) {
          throw E.optional_route(dynamic.route);
        }
        if (dynamic.rest && !dynamic.leaf) {
          throw E.rest_route(dynamic.route);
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
    const files = is.undefined(directory)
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

  static init(config: Partial<Config>, objects: string[], sources?: string[]) {
    return new FileRouter(config).init(objects, sources);
  }

  static load(config: Partial<Config>) {
    return new FileRouter(config).load();
  }
}
