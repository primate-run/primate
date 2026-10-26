import E from "#errors";
import is from "@rcompat/is";

type Input = {
  partitions: Record<string, string>;
  routes: Record<string, string>;
};

export type ClientPartition = {
  name: string;
  prefix: string;
};

type Assignment = {
  partition: ClientPartition;
  prefix: string;
  source: string;
};

const invalid = (path: string) =>
  !path.startsWith("/")
  || path.includes("?")
  || path.includes("#")
  || path.split("/").some(segment => segment === "." || segment === "..");

function route_prefix(path: string) {
  if (invalid(path)) throw E.config_client_partition_route_invalid(path);
  const normalized = path.replaceAll(/\/{2,}/gu, "/");
  return normalized === "/" ? normalized : normalized.replace(/\/$/u, "");
}

function asset_prefix(partition: string, path: string) {
  if (invalid(path)) {
    throw E.config_client_partition_prefix_invalid(partition, path);
  }
  const normalized = path.replaceAll(/\/{2,}/gu, "/");
  return normalized.endsWith("/") ? normalized : `${normalized}/`;
}

function matches(pathname: string, prefix: string) {
  return prefix === "/"
    || pathname === prefix
    || pathname.startsWith(`${prefix}/`);
}

export default class ClientPartitions {
  #partitions: ClientPartition[];
  #assignments: Assignment[];
  #asset_partitions: ClientPartition[];

  constructor(input?: Input) {
    const configured = input ?? {
      partitions: { default: "/" },
      routes: { "/": "default" },
    };
    const prefixes = new Map<string, string>();
    this.#partitions = Object.entries(configured.partitions)
      .map(([name, value]) => {
        const prefix = asset_prefix(name, value);
        const previous = prefixes.get(prefix);
        if (is.defined(previous)) {
          throw E.config_client_partition_prefix_conflict(
            previous,
            name,
            prefix,
          );
        }
        prefixes.set(prefix, name);
        return { name, prefix };
      });
    for (const [index, first] of this.#partitions.entries()) {
      for (const second of this.#partitions.slice(index + 1)) {
        const first_contains_second = first.prefix !== "/"
          && second.prefix.startsWith(first.prefix);
        const second_contains_first = second.prefix !== "/"
          && first.prefix.startsWith(second.prefix);
        if (first_contains_second || second_contains_first) {
          throw E.config_client_partition_prefix_conflict(
            first.name,
            second.name,
            first.prefix.length > second.prefix.length
              ? first.prefix
              : second.prefix,
          );
        }
      }
    }
    this.#asset_partitions = this.#partitions.toSorted(
      (a, b) => b.prefix.length - a.prefix.length,
    );
    const partitions = new Map(this.#partitions
      .map(partition => [partition.name, partition]));
    const routes = new Map<string, string>();
    this.#assignments = Object.entries(configured.routes)
      .map(([source, name]) => {
        const prefix = route_prefix(source);
        const previous = routes.get(prefix);
        if (is.defined(previous)) {
          throw E.config_client_partition_route_conflict(previous, source);
        }
        routes.set(prefix, source);
        const partition = partitions.get(name);
        if (is.undefined(partition)) {
          throw E.config_client_partition_unknown(source, name);
        }
        return { partition, prefix, source };
      }).toSorted((a, b) => b.prefix.length - a.prefix.length);

    if (!routes.has("/")) throw E.config_client_partition_default_missing();
  }

  get values() {
    return [...this.#partitions];
  }

  resolve(pathname: string) {
    return this.#assignments.find(({ prefix }) => matches(pathname, prefix))!
      .partition;
  }

  resolve_asset(pathname: string) {
    return this.#asset_partitions.find(({ prefix }) =>
      prefix === "/" || pathname.startsWith(prefix))
      ?? this.resolve("/");
  }
}
