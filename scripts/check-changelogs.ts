import changelog_check from "./changelog-check.ts";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";

type Plan = {
  blocked?: boolean;
  dryRun: boolean;
  packages: Array<{ name: string; status: string; version: string }>;
};

const root = fs.ref(import.meta.dirname).directory;
const [path, ...flags] = runtime.args;
if (is.undefined(path)) {
  throw new Error("Usage: flog run check:changelogs -- <publish-plan.json> "
    + "[--metadata-only=name:reason]");
}

const exceptions = new Map<string, string>();
for (const flag of flags) {
  if (!flag.startsWith("--metadata-only=")) {
    throw new Error(`Unknown option: ${flag}`);
  }
  const explanation = flag.slice("--metadata-only=".length);
  const separator = explanation.indexOf(":");
  const name = explanation.slice(0, separator);
  const reason = explanation.slice(separator + 1).trim();
  if (separator < 1 || reason.length < 8 || exceptions.has(name)) {
    throw new Error("Metadata-only exception needs a package and a reason "
      + "of at least eight characters");
  }
  exceptions.set(name, reason);
}

const plan = await fs.ref(path).json<Plan>();
if (plan.dryRun !== true || plan.blocked === true
  || !is.array(plan.packages) || plan.packages.some(pkg =>
    pkg.status !== "dry-run" || !is.string(pkg.name)
      || !is.string(pkg.version))) {
  throw new Error("Expected a successful Flog publish --dry-run --json plan");
}

const workspaces = [
  ...await root.join("packages").dirs(),
  ...await root.join("backends").dirs(),
];
const by_name = new Map<string, typeof workspaces[number]>();
for (const directory of workspaces) {
  const manifest = directory.join("package.json");
  if (!await manifest.exists()) continue;
  const { name } = await manifest.json<{ name: string }>();
  by_name.set(name, directory);
}

const errors: string[] = [];
const documented = new Set<string>();
for (const { name, version } of plan.packages) {
  const directory = by_name.get(name);
  if (is.undefined(directory)) {
    errors.push(`${name}: selected package is not in packages/ or backends/`);
    continue;
  }
  const { version: manifestVersion } = await directory.join("package.json")
    .json<{ version: string }>();
  const file = directory.join("CHANGELOG.md");
  const changelog = await file.exists() ? await file.text() : undefined;
  if (is.defined(changelog)) documented.add(name);
  errors.push(...changelog_check.verify({
    changelog, manifestVersion, name, version,
  }, exceptions.get(name)));
}
for (const [name, reason] of exceptions) {
  if (!documented.has(name)) {
    errors.push(`${name}: metadata-only exception requires a selected package `
      + "with a changelog");
  } else {
    console.log(`${name}: metadata-only exception: ${reason}`);
  }
}
if (errors.length > 0) throw new Error(errors.join("\n"));
console.log(`Checked ${plan.packages.length} selected package(s)`);
