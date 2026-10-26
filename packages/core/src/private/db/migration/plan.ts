import E from "#db/errors";
import declaration from "#db/migration/declaration";
import is from "@rcompat/is";

export type MigrationInfo = {
  id: string;
  name: string;
  parents: readonly string[];
};

export type MigrationPlan<T extends MigrationInfo = MigrationInfo> = {
  applied: string[];
  applied_heads: string[];
  heads: string[];
  pending: T[];
  status: "clean" | "pending";
};

export default function migration_plan<T extends MigrationInfo>(
  migrations: T[],
  applied: string[],
): MigrationPlan<T> {
  for (const entry of migrations) {
    if (!declaration.ID.test(entry.id)) throw E.migration_id_invalid(entry.id);
    if (!is.array(entry.parents)) throw E.migration_parents_invalid(entry.id);
    if (new Set(entry.parents).size !== entry.parents.length) {
      throw E.migration_parent_duplicate(entry.id);
    }
    for (const parent of entry.parents) {
      if (!declaration.ID.test(parent)) {
        throw E.migration_parent_invalid(entry.id, parent);
      }
    }
  }

  const names = new Map<string, string[]>();
  for (const { id, name } of migrations) {
    names.set(id, [...names.get(id) ?? [], name]);
  }

  const duplicate = [...names].find(([, files]) => files.length > 1);
  if (is.defined(duplicate)) {
    const [id, files] = duplicate;
    throw E.migration_id_duplicate(id, files);
  }

  const by_id = new Map(migrations.map(entry => [entry.id, entry]));
  for (const migration of migrations) {
    for (const parent of migration.parents) {
      if (!by_id.has(parent)) {
        throw E.migration_parent_missing(migration.id, parent);
      }
    }
  }

  const children = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const migration of migrations) {
    indegree.set(migration.id, migration.parents.length);
    children.set(migration.id, []);
  }
  for (const migration of migrations) {
    for (const parent of migration.parents) {
      children.get(parent)!.push(migration.id);
    }
  }
  for (const descendants of children.values()) descendants.sort();

  const ready = migrations
    .filter(entry => entry.parents.length === 0)
    .map(entry => entry.id)
    .sort();
  const ordered: T[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    ordered.push(by_id.get(id)!);
    for (const child of children.get(id)!) {
      const count = indegree.get(child)! - 1;
      indegree.set(child, count);
      if (count === 0) {
        ready.push(child);
        ready.sort();
      }
    }
  }
  if (ordered.length !== migrations.length) {
    const cyclic = [...indegree]
      .filter(([, count]) => count > 0)
      .map(([id]) => id)
      .sort();
    throw E.migration_cycle(cyclic);
  }

  const roots = ordered.filter(entry => entry.parents.length === 0);
  if (ordered.length > 0 && roots.length !== 1) {
    throw E.migration_root_count(roots.map(entry => entry.id));
  }

  const applied_ids = new Set(applied);
  const unknown = applied.find(id => !by_id.has(id));
  if (is.defined(unknown)) throw E.migration_applied_unknown(unknown);
  for (const id of applied_ids) {
    const missing = by_id.get(id)!.parents.find(parent =>
      !applied_ids.has(parent));
    if (is.defined(missing)) {
      throw E.migration_applied_parent_missing(id, missing);
    }
  }

  const pending = ordered.filter(({ id }) => !applied_ids.has(id));
  const heads = ordered
    .filter(entry => children.get(entry.id)!.length === 0)
    .map(entry => entry.id);
  const applied_heads = ordered
    .filter(entry => applied_ids.has(entry.id))
    .filter(entry => children.get(entry.id)!
      .every(child => !applied_ids.has(child)))
    .map(entry => entry.id);

  return {
    applied: ordered.filter(entry => applied_ids.has(entry.id))
      .map(entry => entry.id),
    applied_heads,
    heads,
    pending,
    status: pending.length > 0 ? "pending" : "clean",
  };
}
