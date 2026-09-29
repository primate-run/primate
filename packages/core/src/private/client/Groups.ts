import E from "#errors";
import is from "@rcompat/is";

type Input = {
  groups: Record<string, string>;
  routes: Record<string, string>;
};

export type ClientGroup = {
  name: string;
  prefix: string;
};

type Assignment = {
  group: ClientGroup;
  prefix: string;
  source: string;
};

const invalid = (path: string) =>
  !path.startsWith("/")
  || path.includes("?")
  || path.includes("#")
  || path.split("/").some(segment => segment === "." || segment === "..");

function route_prefix(path: string) {
  if (invalid(path)) throw E.config_client_group_route_invalid(path);
  const normalized = path.replaceAll(/\/{2,}/gu, "/");
  return normalized === "/" ? normalized : normalized.replace(/\/$/u, "");
}

function asset_prefix(group: string, path: string) {
  if (invalid(path)) throw E.config_client_group_prefix_invalid(group, path);
  const normalized = path.replaceAll(/\/{2,}/gu, "/");
  return normalized.endsWith("/") ? normalized : `${normalized}/`;
}

function matches(pathname: string, prefix: string) {
  return prefix === "/"
    || pathname === prefix
    || pathname.startsWith(`${prefix}/`);
}

export default class ClientGroups {
  #groups: ClientGroup[];
  #assignments: Assignment[];
  #asset_groups: ClientGroup[];

  constructor(input?: Input) {
    const configured = input ?? {
      groups: { default: "/" },
      routes: { "/": "default" },
    };
    const prefixes = new Map<string, string>();
    this.#groups = Object.entries(configured.groups).map(([name, value]) => {
      const prefix = asset_prefix(name, value);
      const previous = prefixes.get(prefix);
      if (is.defined(previous)) {
        throw E.config_client_group_prefix_conflict(previous, name, prefix);
      }
      prefixes.set(prefix, name);
      return { name, prefix };
    });
    for (const [index, first] of this.#groups.entries()) {
      for (const second of this.#groups.slice(index + 1)) {
        if ((first.prefix !== "/" && second.prefix.startsWith(first.prefix))
          || (second.prefix !== "/" && first.prefix.startsWith(second.prefix))) {
          throw E.config_client_group_prefix_conflict(
            first.name,
            second.name,
            first.prefix.length > second.prefix.length
              ? first.prefix
              : second.prefix,
          );
        }
      }
    }
    this.#asset_groups = this.#groups.toSorted(
      (a, b) => b.prefix.length - a.prefix.length,
    );
    const groups = new Map(this.#groups.map(group => [group.name, group]));
    const routes = new Map<string, string>();
    this.#assignments = Object.entries(configured.routes).map(([source, name]) => {
      const prefix = route_prefix(source);
      const previous = routes.get(prefix);
      if (is.defined(previous)) {
        throw E.config_client_group_route_conflict(previous, source);
      }
      routes.set(prefix, source);
      const group = groups.get(name);
      if (is.undefined(group)) throw E.config_client_group_unknown(source, name);
      return { group, prefix, source };
    }).toSorted((a, b) => b.prefix.length - a.prefix.length);

    if (!routes.has("/")) throw E.config_client_group_default_missing();
  }

  get values() {
    return [...this.#groups];
  }

  resolve(pathname: string) {
    return this.#assignments.find(({ prefix }) => matches(pathname, prefix))!
      .group;
  }

  resolve_asset(pathname: string) {
    return this.#asset_groups.find(({ prefix }) =>
      prefix === "/" || pathname.startsWith(prefix))
      ?? this.resolve("/");
  }
}
