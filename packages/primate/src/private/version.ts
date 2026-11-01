import fs from "@rcompat/fs";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";

type Version = {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | undefined;
  raw: string;
};

type Resolver = {
  packageJSON(from?: string): Promise<{ name?: string; version?: string }>;
  resolve(specifier: string, from: string): string;
};

const VERSION = new RegExp([
  "^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)",
  "(?:-([0-9A-Za-z.-]+))?(?:\\+[0-9A-Za-z.-]+)?$",
].join(""));

function parse(raw: string): Version {
  const match = VERSION.exec(raw);
  if (is.null(match)) throw new Error(`invalid Primate version ${raw}`);

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4],
    raw,
  };
}

function line(value: Version) {
  return `${value.major}.${value.minor}`;
}

function compare(left: Version, right: Version) {
  for (const key of ["major", "minor", "patch"] as const) {
    if (left[key] !== right[key]) return left[key] - right[key];
  }

  if (is.undefined(left.prerelease) && is.defined(right.prerelease)) return 1;
  if (is.defined(left.prerelease) && is.undefined(right.prerelease)) return -1;
  return (left.prerelease ?? "").localeCompare(right.prerelease ?? "");
}

function adjacent(from: string, to: string) {
  const source = parse(`${from}.0`);
  const target = parse(`${to}.0`);
  return target.major === source.major && target.minor === source.minor + 1
    || target.major === source.major + 1 && target.minor === 0;
}

async function installed(root: string, resolver: Resolver = runtime) {
  let entry: string;
  try {
    entry = resolver.resolve("primate", root);
  } catch {
    throw new Error(
      "could not resolve the application's installed primate package",
    );
  }

  let package_json: { name?: string; version?: string };
  try {
    package_json = await resolver.packageJSON(fs.ref(entry).directory.path);
  } catch {
    throw new Error("could not read the installed primate package manifest");
  }
  if (package_json.name !== "primate" || !is.string(package_json.version)) {
    throw new Error("the resolved primate package has no valid version");
  }
  return parse(package_json.version);
}

const version = { adjacent, compare, installed, line, parse };

export type { Resolver, Version };
export default version;
