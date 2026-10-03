import E from "#db/errors";
import is from "@rcompat/is";

export type MigrationInfo = {
  id: number;
  name: string;
};

export type MigrationPlan<T extends MigrationInfo = MigrationInfo> = {
  current: number;
  target: number;
  pending: T[];
  status: "ahead" | "clean" | "pending";
};

export default function migration_plan<T extends MigrationInfo>(
  migrations: T[],
  applied: number[],
): MigrationPlan<T> {
  const ordered = migrations.toSorted((a, b) => a.id - b.id);
  const names = new Map<number, string[]>();
  for (const { id, name } of ordered) {
    names.set(id, [...names.get(id) ?? [], name]);
  }

  const duplicate = [...names].find(([, files]) => files.length > 1);
  if (is.defined(duplicate)) {
    const [id, files] = duplicate;
    throw E.migration_id_duplicate(id, files);
  }

  const applied_ids = new Set(applied);
  const current = applied.length === 0 ? 0 : Math.max(...applied);
  const out_of_order = ordered.find(({ id }) =>
    id < current && !applied_ids.has(id),
  );
  if (is.defined(out_of_order)) {
    throw E.migration_out_of_order(
      out_of_order.id,
      out_of_order.name,
      current,
    );
  }

  const target = ordered.at(-1)?.id ?? 0;
  const pending = ordered.filter(({ id }) => !applied_ids.has(id));

  return {
    current,
    target,
    pending,
    status: current > target
      ? "ahead"
      : pending.length > 0 ? "pending" : "clean",
  };
}
