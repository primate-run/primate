import MemoryDB from "#db/MemoryDB";
import upgrade from "#db/migration/upgrade";
import type { UpgradePlan } from "#db/migration/upgrade";
import migration_store from "#db/migration/store";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";

test.case("prepares a stable linear mapping shape", assert => {
  const plan = upgrade.prepare([
    "10-add-posts.ts",
    "2-add-users.ts",
    "notes.txt",
  ]);

  assert(plan.entries.map(entry => entry.file))
    .equals(["2-add-users.ts", "10-add-posts.ts"]);
  assert(plan.entries.every(entry => /^[0-9a-f]{8}$/.test(entry.id))).true();
  assert(new Set(plan.entries.map(entry => entry.id)).size).equals(2);
  assert(plan.entries[0].parents).equals([]);
  assert(plan.entries[1].parents).equals([plan.entries[0].id]);
});

test.case("upgrade preparation rejects duplicate legacy numbers", assert => {
  assert(() => upgrade.prepare([
    "1-first.ts",
    "1-second.ts",
  ])).throws(Error);
});

test.case("upgrade preparation requires legacy files", assert => {
  assert(() => upgrade.prepare(["descriptive.ts"])).throws(Error);
});

test.case("unsupported database rejects conversion before ledger access",
  async assert => {
    class UnsupportedDB extends MemoryDB {
      readonly capabilities = {
        migrations: { supported: false, name: "JSONDB" },
      } as const;
    }
    const db = new UnsupportedDB();
    const plan: UpgradePlan = {
      version: 1,
      entries: [{
        file: "1-root.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }],
    };
    const root = await runtime.projectRoot();
    const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
    await file.writeJSON(plan);
    const saved = await file.text();
    try {
      let message = "";
      try {
        await upgrade.convert(file, plan, { db, table: "migration" });
      } catch (error) {
        message = (error as Error).message;
      }
      assert(message).includes("JSONDB cannot be used as migrations.db");
      assert(Object.keys(db.client)).equals([]);
      assert(await file.text()).equals(saved);
    } finally {
      await file.remove();
    }
  });

for (const applied of [2, 3]) {
  test.case(`converts ${applied === 3 ? "fully" : "partially"} applied ledger`,
    async assert => {
      const db = new MemoryDB();
      const table = `migration_${applied}`;
      const legacy = {
        table,
        pk: "id",
        generate_pk: false,
        types: { id: "u16", applied: "datetime" },
      } as const;
      await db.schema.create(
        table,
        { name: "id", generate: false },
        legacy.types,
      );
      for (let id = 1; id <= applied; id++) {
        await db.create(legacy, { id, applied: new Date(2026, 0, id) });
      }

      const plan: UpgradePlan = {
        version: 1,
        entries: [1, 2, 3].map((legacy_id, index) => ({
          file: `${legacy_id}-migration.ts`,
          legacy: legacy_id,
          id: `0000000${legacy_id}`,
          parents: index === 0 ? [] : [`0000000${legacy_id - 1}`],
        })),
      };
      const root = await runtime.projectRoot();
      const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
      await file.writeJSON(plan);
      try {
        await upgrade.convert(file, plan, { db, table });
        const rows = db.read({
          table,
          pk: "id",
          generate_pk: false,
          types: { id: "string", applied: "datetime" },
        }, { where: {} });
        assert(rows.map(row => row.id))
          .equals(plan.entries.slice(0, applied).map(entry => entry.id));
        assert(plan.completed).true();
        assert(plan.ledger?.map(row => row.legacy))
          .equals(Array.from({ length: applied }, (_, index) => index + 1));
        assert(rows.map(row => is.date(row.applied)
          ? row.applied.toISOString()
          : "invalid"))
          .equals(plan.ledger?.map(row => row.applied));
      } finally {
        await file.remove();
      }
    });
}

test.case("reuses stable mappings across independent numeric ledgers",
  async assert => {
    const plan: UpgradePlan = {
      version: 1,
      entries: [1, 2, 3].map((legacy, index) => ({
        file: `${legacy}-migration.ts`,
        legacy,
        id: `0000000${legacy}`,
        parents: index === 0 ? [] : [`0000000${legacy - 1}`],
      })),
    };
    const root = await runtime.projectRoot();
    const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
    await file.writeJSON(plan);
    try {
      for (const [environment, applied] of [1, 2].entries()) {
        const db = new MemoryDB();
        const table = `migration_environment_${environment}`;
        const legacy = {
          table,
          pk: "id",
          generate_pk: false,
          types: { id: "u16", applied: "datetime" },
        } as const;
        await db.schema.create(table, { name: "id", generate: false },
          legacy.types);
        const timestamps = Array.from({ length: applied }, (_, index) =>
          new Date(Date.UTC(2020 + environment, 0, index + 1)));
        for (let index = 0; index < applied; index++) {
          await db.create(legacy, {
            id: index + 1,
            applied: timestamps[index],
          });
        }

        await upgrade.convert(file, plan, { db, table });
        assert(plan.ledger?.map(row => row.applied))
          .equals(timestamps.map(date => date.toISOString()));
        assert(plan.recovery?.table).equals(table);
        assert(plan.completed).true();
      }
    } finally {
      await file.remove();
    }
  });

test.case("does not restore another target snapshot into an empty database",
  async assert => {
    const db = new MemoryDB();
    const table = "migration_empty_target";
    const plan: UpgradePlan = {
      version: 1,
      entries: [{
        file: "1-root.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }],
      ledger: [{
        legacy: 1,
        id: "00000001",
        applied: "2020-01-01T00:00:00.000Z",
      }],
      recovery: { table: "migration_other", token: crypto.randomUUID() },
      completed: true,
    };
    const root = await runtime.projectRoot();
    const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
    await file.writeJSON(plan);
    try {
      await upgrade.convert(file, plan, { db, table });
      const converted = migration_store.create({ db, table });
      assert(await converted.find()).equals([]);
      assert(plan.ledger).equals([]);
      assert(plan.recovery?.table).equals(table);
      assert(plan.completed).true();
    } finally {
      await file.remove();
    }
  });

test.case("rejects an inconsistent ledger before deleting it", async assert => {
  const db = new MemoryDB();
  const table = "migration_inconsistent";
  const types = { id: "u16", applied: "datetime" } as const;
  const as = { table, pk: "id", generate_pk: false, types } as const;
  await db.schema.create(table, { name: "id", generate: false }, types);
  await db.create(as, { id: 2, applied: new Date(2026, 0, 2) });

  const plan: UpgradePlan = {
    version: 1,
    entries: [{
      file: "1-root.ts",
      legacy: 1,
      id: "00000001",
      parents: [],
    }, {
      file: "2-child.ts",
      legacy: 2,
      id: "00000002",
      parents: ["00000001"],
    }],
  };
  const root = await runtime.projectRoot();
  const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
  await file.writeJSON(plan);
  try {
    let failed = false;
    try {
      await upgrade.convert(file, plan, { db, table });
    } catch {
      failed = true;
    }
    assert(failed).true();
    assert(await db.schema.introspect(table, "id")).equals({
      id: ["u16"],
      applied: ["datetime"],
    });
  } finally {
    await file.remove();
  }
});

test.case("refreshes a stale snapshot from the live numeric ledger",
  async assert => {
    const db = new MemoryDB();
    const table = "migration_changed_legacy";
    const types = { id: "u16", applied: "datetime" } as const;
    const as = { table, pk: "id", generate_pk: false, types } as const;
    await db.schema.create(table, { name: "id", generate: false }, types);
    await db.create(as, { id: 1, applied: new Date("2026-01-01T00:00:00Z") });

    const plan: UpgradePlan = {
      version: 1,
      entries: [{
        file: "1-root.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }],
      ledger: [{
        legacy: 1,
        id: "00000001",
        applied: "2020-01-01T00:00:00.000Z",
      }],
      completed: true,
    };
    const root = await runtime.projectRoot();
    const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
    await file.writeJSON(plan);
    try {
      await upgrade.convert(file, plan, { db, table });
      assert(plan.completed).true();
      assert(plan.ledger?.map(row => row.applied))
        .equals(["2026-01-01T00:00:00.000Z"]);
      assert(await db.schema.introspect(table, "id")).equals({
        id: ["string"], applied: ["datetime"],
      });
    } finally {
      await file.remove();
    }
  });

test.case("rejects changed timestamps in a partially converted ledger",
  async assert => {
    const db = new MemoryDB();
    const table = "migration_changed_converted";
    const types = { id: "string", applied: "datetime" } as const;
    const as = { table, pk: "id", generate_pk: false, types } as const;
    await db.schema.create(table, { name: "id", generate: false }, types);
    await db.create(as, {
      id: "00000001",
      applied: new Date("2026-01-01T00:00:00Z"),
    });

    const plan: UpgradePlan = {
      version: 1,
      entries: [{
        file: "1-root.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }, {
        file: "2-child.ts",
        legacy: 2,
        id: "00000002",
        parents: ["00000001"],
      }],
      ledger: [{
        legacy: 1,
        id: "00000001",
        applied: "2020-01-01T00:00:00.000Z",
      }, {
        legacy: 2,
        id: "00000002",
        applied: "2020-01-02T00:00:00.000Z",
      }],
      recovery: { table, token: crypto.randomUUID() },
    };
    const root = await runtime.projectRoot();
    const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
    await file.writeJSON(plan);
    try {
      await migration_store.begin_upgrade_recovery(
        { db, table },
        plan.recovery!.token,
      );
      let failed = false;
      try {
        await upgrade.convert(file, plan, { db, table });
      } catch {
        failed = true;
      }
      assert(failed).true();
      assert(plan.completed).undefined();
      assert(db.read(as, { where: {} }).map(row => row.id))
        .equals(["00000001"]);
    } finally {
      await file.remove();
    }
  });

test.case("resumes a partially converted ledger with its saved timestamps",
  async assert => {
    const db = new MemoryDB();
    const table = "migration_resume_converted";
    const types = { id: "string", applied: "datetime" } as const;
    const as = { table, pk: "id", generate_pk: false, types } as const;
    const applied = [
      "2020-01-01T00:00:00.000Z",
      "2020-01-02T00:00:00.000Z",
    ];
    await db.schema.create(table, { name: "id", generate: false }, types);
    await db.create(as, { id: "00000001", applied: new Date(applied[0]) });

    const plan: UpgradePlan = {
      version: 1,
      entries: [{
        file: "1-root.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }, {
        file: "2-child.ts",
        legacy: 2,
        id: "00000002",
        parents: ["00000001"],
      }],
      ledger: applied.map((timestamp, index) => ({
        legacy: index + 1,
        id: `0000000${index + 1}`,
        applied: timestamp,
      })),
      recovery: { table, token: crypto.randomUUID() },
    };
    const root = await runtime.projectRoot();
    const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
    await file.writeJSON(plan);
    try {
      await migration_store.begin_upgrade_recovery(
        { db, table },
        plan.recovery!.token,
      );
      await upgrade.convert(file, plan, { db, table });
      assert(plan.completed).true();
      assert(db.read(as, { where: {} }).map(row => is.date(row.applied)
        ? row.applied.toISOString()
        : "invalid")).equals(applied);
    } finally {
      await file.remove();
    }
  });
