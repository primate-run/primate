import bundle from "#db/migration/bundle";
import type DB from "#db/DB";
import declaration, {
  type MigrationDeclaration,
} from "#db/migration/declaration";
import type { MigrationInfo } from "#db/migration/plan";
import type { FileRef } from "@rcompat/fs";
import runtime from "@rcompat/runtime";

export type MigrationFile = MigrationInfo & {
  file: FileRef;
  run?: MigrationDeclaration<DB>["run"];
};

export default async function migration_files(dir: FileRef) {
  const files = (await dir.files({ filter: /\.[jt]s$/ }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  if (files.length === 0) return [];

  const imports = files.map((file, index) =>
    `import migration${index} from ${JSON.stringify(file.path)};`,
  ).join("\n");
  const entries = files.map((_, index) => `migration${index}`).join(",");
  const contents = `${imports}\nexport default [${entries}];`;
  const root = await runtime.projectRoot(dir.path);
  const declarations = await bundle(root, contents) as unknown[];

  return files.map((file, index) => ({
    ...declaration.parse(declarations[index] as MigrationDeclaration<DB>),
    file,
    name: file.name,
  })) as MigrationFile[];
}
