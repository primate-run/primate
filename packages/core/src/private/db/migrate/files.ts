import type { MigrationInfo } from "#db/migrate/plan";
import type { FileRef } from "@rcompat/fs";

export type MigrationFile = MigrationInfo & { file: FileRef };

export default async function migration_files(dir: FileRef) {
  return (await dir.files({ filter: /\d+-.*\.[jt]s$/ }))
    .map(file => ({
      file,
      id: parseInt(file.name.split("-")[0]),
      name: file.name,
    }))
    .toSorted((a, b) => a.id - b.id);
}
