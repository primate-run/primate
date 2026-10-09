import migration_plan, { type MigrationInfo } from "#db/migration/plan";
import type { Asserter } from "@rcompat/test";
import test from "@rcompat/test";

const migration = (
  id: string,
  parents: string[] = [],
): MigrationInfo => ({ id, parents, name: `${id}.ts` });

function rejects(body: () => unknown, text: string, assert: Asserter) {
  try {
    body();
    assert(false).true();
  } catch (error) {
    assert(String(error)).includes(text);
  }
}

test.case("plans forks and diamonds deterministically", assert => {
  const root = migration("00000001");
  const left = migration("00000003", [root.id]);
  const right = migration("00000002", [root.id]);
  const merge = migration("00000004", [left.id, right.id]);
  const plan = migration_plan([merge, left, root, right], [root.id]);

  assert(plan.pending.map(entry => entry.id))
    .equals([right.id, left.id, merge.id]);
  assert(plan.heads).equals([merge.id]);
  assert(plan.applied_heads).equals([root.id]);
  assert(plan.status).equals("pending");
});

test.case("supports merge-only migrations and partial diamonds", assert => {
  const migrations = [
    migration("00000001"),
    migration("00000002", ["00000001"]),
    migration("00000003", ["00000001"]),
    migration("00000004", ["00000002", "00000003"]),
  ];
  const plan = migration_plan(migrations, ["00000001", "00000003"]);
  assert(plan.pending.map(entry => entry.id))
    .equals(["00000002", "00000004"]);
});

test.case("rejects duplicate IDs", assert => {
  rejects(() => migration_plan([
    migration("00000001"),
    { ...migration("00000001"), name: "other.ts" },
  ], []), "multiple files", assert);
});

test.case("rejects missing parents", assert => {
  rejects(() => migration_plan([
    migration("00000001"),
    migration("00000002", ["ffffffff"]),
  ], []), "missing parent", assert);
});

test.case("rejects malformed IDs and duplicate parents", assert => {
  rejects(() => migration_plan([
    migration("not-an-id"),
  ], []), "lowercase hexadecimal", assert);
  rejects(() => migration_plan([
    migration("00000001"),
    migration("00000002", ["00000001", "00000001"]),
  ], []), "more than once", assert);
});

test.case("rejects cycles", assert => {
  rejects(() => migration_plan([
    migration("00000001", ["00000002"]),
    migration("00000002", ["00000001"]),
  ], []), "cycle", assert);
});

test.case("rejects multiple roots", assert => {
  rejects(() => migration_plan([
    migration("00000001"),
    migration("00000002"),
  ], []), "one root", assert);
});

test.case("rejects unknown applied IDs", assert => {
  rejects(() => migration_plan([
    migration("00000001"),
  ], ["ffffffff"]), "unknown applied", assert);
});

test.case("rejects applied nodes with unapplied parents", assert => {
  rejects(() => migration_plan([
    migration("00000001"),
    migration("00000002", ["00000001"]),
  ], ["00000002"]), "unapplied parent", assert);
});
