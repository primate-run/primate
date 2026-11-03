import E from "#route/file-router-errors";
import group from "#route/group";
import type MatchedRoute from "#route/MatchedRoute";
import type { Dict } from "@rcompat/type";
import is from "@rcompat/is";

type Match = MatchedRoute | undefined;
type Params = Dict<string | undefined>;
type Specials = Dict<string[] | undefined>;
type NodeConfig = {
  specials: Record<string, { recursive: boolean }>;
};
type NodePredicate = (node: FileRouterNode) => boolean;

const ROOT = Symbol("root");
const SPECIAL = Symbol("special");
const STATIC = Symbol("static");
const CATCH = Symbol("catch");
const OPTIONAL_CATCH = Symbol("optional-catch");
const REST = Symbol("rest");
const OPTIONAL_REST = Symbol("optional-rest");
const GROUP = Symbol("group");

const to_type = (segment: string) => {
  if (segment.startsWith("+")) return SPECIAL;
  if (group.is_route_group(segment)) return GROUP;
  if (segment.startsWith("[[...")) return OPTIONAL_REST;
  if (segment.startsWith("[...")) return REST;
  if (segment.startsWith("[[")) return OPTIONAL_CATCH;
  if (segment.startsWith("[")) return CATCH;
  if (segment === "$") return ROOT;
  return STATIC;
};

function decode_param(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export default class FileRouterNode {
  #parent: FileRouterNode | null;
  #segment: string;
  #type: symbol;
  #path?: string;
  static #config: NodeConfig;
  #statics: FileRouterNode[] = [];
  #dynamics: FileRouterNode[] = [];
  #groups: FileRouterNode[] = [];
  #specials: FileRouterNode[] = [];

  static set config(config: NodeConfig) {
    this.#config = { ...config };
  }

  static get config() {
    return this.#config;
  }

  constructor(parent: FileRouterNode | null, segment: string, path?: string) {
    this.#parent = parent;
    this.#type = to_type(segment);
    this.#segment = segment.startsWith("[[") ? segment.slice(1, -1) : segment;
    this.#path = path;
  }

  get parent() {
    return this.#parent;
  }

  get segment() {
    return this.#segment;
  }

  get path() {
    return this.#path;
  }

  get type() {
    return this.#type;
  }

  get dynamic() {
    return this.catch || this.rest;
  }

  get catch() {
    return this.type === CATCH || this.type === OPTIONAL_CATCH;
  }

  get rest() {
    return this.type === REST || this.type === OPTIONAL_REST;
  }

  get optional() {
    return this.type === OPTIONAL_CATCH || this.type === OPTIONAL_REST;
  }

  get leaf() {
    return this.#statics.length
      + this.#dynamics.length
      + this.#groups.length
      + this.#specials.length === 0;
  }

  get has_path() {
    return is.defined(this.path);
  }

  get #children() {
    return [
      ...this.#statics,
      ...this.#dynamics,
      ...this.#groups,
      ...this.#specials,
    ];
  }

  check(predicate: NodePredicate) {
    predicate(this);
    for (const child of this.#children) child.check(predicate);
  }

  statics() {
    return this.#statics;
  }

  optionals() {
    return this.#dynamics.filter(({ type }) =>
      type === OPTIONAL_CATCH || type === OPTIONAL_REST);
  }

  dynamics() {
    return this.#dynamics;
  }

  groups() {
    return this.#groups;
  }

  #ranked_dynamics() {
    return [
      ...this.#dynamics.filter(child => child.catch),
      ...this.#dynamics.filter(child => child.rest),
    ];
  }

  specials() {
    return this.#specials;
  }

  max(predicate: NodePredicate, depth = 1) {
    let max = predicate(this) ? depth : 1;
    for (const child of this.#children) {
      const child_max = child.max(predicate, depth + 1);
      if (child_max > max) max = child_max;
    }
    return max;
  }

  collect(collected: Specials = {}, recursed = new Set<string>()): Specials {
    const { parent } = this;
    if (is.null(parent)) return collected;
    for (const special of parent.specials()) {
      const name = special.#segment.slice(1);
      const { recursive } = FileRouterNode.#config.specials[name] ?? {};
      if (!recursive && recursed.has(name)) continue;
      const paths = collected[name] ?? [];
      collected[name] = paths.concat(special.#path as string);
      if (!recursive) recursed.add(name);
    }
    return parent.collect(collected, recursed);
  }

  filed(segment: string, path: string) {
    const child = new FileRouterNode(this, segment, path);
    if (child.type === SPECIAL) this.#specials.push(child);
    else if (child.type === GROUP) this.#groups.push(child);
    else if (child.dynamic) this.#dynamics.push(child);
    else this.#statics.push(child);
  }

  interim(segment: string) {
    const type = to_type(segment);
    const children = type === STATIC
      ? this.#statics
      : type === GROUP
      ? this.#groups
      : this.#dynamics;
    const existing = children.find(child => child.#segment === segment);
    if (is.defined(existing)) return existing;
    const interim = new FileRouterNode(this, segment);
    if (interim.type === STATIC) this.#statics.push(interim);
    else if (interim.type === GROUP) this.#groups.push(interim);
    else this.#dynamics.push(interim);
    return interim;
  }

  next(parts: string[], params: Params, allow_index = true): Match {
    if (parts.length === 0) return undefined;
    const [first] = parts;
    const static_child = this.#statics.find(child => child.#segment === first);
    const candidates = is.undefined(static_child) ? [] : [static_child];
    candidates.push(...this.#groups, ...this.#ranked_dynamics());
    for (const child of candidates) {
      const matched = child.match(parts, params, allow_index);
      if (is.defined(matched)) return matched;
      if (allow_index) {
        const index = child.match([...parts, "index"], params, false);
        if (index?.segment === "index") return index;
      }
    }
    return undefined;
  }

  return(parts: string[], params: Params, path = this.#path): Match {
    const segment = this.#segment;
    const specials = this.collect();
    if (parts.length > 0 && segment === parts[0]) {
      return { params, path: path as string, segment, specials };
    }
    if (parts.length === 0) {
      if (this.dynamic && !this.optional) return undefined;
      return { params, path: path as string, segment, specials };
    }
    const next = { ...params };
    if (this.catch) {
      const key = segment.slice(1, -1);
      const captured = parts[0];
      next[key] = decode_param(captured);
      return { params: next, path: path as string, segment, specials };
    }
    if (this.rest) {
      const name = segment.slice(4, -1);
      const raw = parts.join("/");
      if (raw === "" && !this.optional) return undefined;
      if (raw !== "") next[name] = decode_param(raw);
      return { params: next, path: path as string, segment, specials };
    }
  }

  #match_anchor(parts: string[], params: Params) {
    if (is.defined(this.#path)) return this.return(parts, params);
    for (const route_group_node of this.#groups) {
      const matched = route_group_node.#match_empty(params);
      if (is.defined(matched)) return matched;
    }
    const optional = this.#ranked_dynamics().find(child => child.optional);
    return optional?.return([], params, optional.#path);
  }

  #match_empty(params: Params): Match {
    for (const route_group_node of this.#groups) {
      const matched = route_group_node.#match_empty(params);
      if (is.defined(matched)) return matched;
    }
    const optional = this.#ranked_dynamics().find(child => child.optional);
    if (is.defined(optional)) {
      return optional.return([], params, optional.#path);
    }
    const index = this.#statics.find(child => child.#segment === "index");
    return index?.return(["index"], params);
  }

  #match_recurse(parts: string[], params: Params, allow_index: boolean) {
    if (parts.length === 0) return undefined;
    const [first, ...rest] = parts;
    if (this.#segment === first) return this.next(rest, params, allow_index);
    if (this.catch) {
      const key = this.#segment.slice(1, -1);
      const next = { ...params, [key]: decode_param(first) };
      return this.next(rest, next, allow_index);
    }
    if (this.rest) {
      const name = this.#segment.slice(4, -1);
      const next = { ...params, [name]: parts.join("/") };
      return this.return(parts, next);
    }
  }

  match(parts: string[], params: Params = {}, allow_index = true): Match {
    if (this.#type === GROUP) {
      return parts.length === 0
        ? this.#match_empty(params)
        : this.next(parts, params, allow_index);
    }
    if (this.#type === ROOT) {
      if (parts.length === 0) {
        for (const route_group_node of this.#groups) {
          const matched = route_group_node.#match_empty(params);
          if (is.defined(matched)) return matched;
        }
        const optional = this.#ranked_dynamics().find(child => child.optional);
        return optional?.return([], params, optional.#path);
      }
      return this.next(parts, params, allow_index);
    }
    if (parts.length <= 1) return this.#match_anchor(parts, params);
    return this.#match_recurse(parts, params, allow_index);
  }

  flatten(): { path: string | undefined; segment: string; type: symbol }[] {
    const children = this.#children;
    return children.map(({ path, segment, type }) => ({ path, segment, type }))
      .concat(this.leaf ? [] : children.flatMap(child => child.flatten()));
  }

  unique() {
    const counts = this.#children.reduce((acc, child) => {
      const key = `${child.#segment}::${child.#type.toString()}`;
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {} as Dict<number>);
    for (const [key, count] of Object.entries(counts)) {
      if (count > 1) throw E.double_route(key.split("::")[0]);
    }
    const has_optionals = this.optionals().length > 0;
    if (has_optionals && this.has_path) throw E.double_route(this.#segment);
    for (const child of this.statics()) {
      if (child.#segment === "index" && is.defined(child.#path)) {
        if (this.#type === STATIC && this.has_path) {
          throw E.double_route(this.#segment);
        }
        if (has_optionals) throw E.double_route(this.#segment);
      }
    }
  }
}
