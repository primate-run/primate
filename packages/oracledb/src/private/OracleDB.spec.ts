import OracleDB from "#OracleDB";
import baseTest from "@primate/core/db/test";
import testSQL from "@primate/core/db/testSQL";
import testTransaction from "@primate/core/db/testTransaction";
import store from "@primate/core/store";
import is from "@rcompat/is";
import tests from "@rcompat/test";
import p from "pema";

const config = {
  database: "FREEPDB1",
  username: "primate",
  password: "primate",
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

testTransaction(() => ({
  first: new OracleDB(config),
  second: new OracleDB(config),
}));

baseTest(new OracleDB(config));

const db = new OracleDB(config, { debug: true });

testSQL(db, setup => {
  const { test, $ } = setup;

  test.case("ddl with no input or output", async assert => {
    await $(async () => {
      await db.sql("CREATE INDEX idx_users_name ON users (name)");
      assert(true).equals(true);
    });
  });
});

const sql_as = (table: string) => ({
  table,
  pk: "id",
  generate_pk: false,
  types: { id: "u16", name: "string" } as const,
});

const sql_cases = [{
  name: "parameterized insert",
  seed: [{ id: 1, name: "original" }],
  async run(database: OracleDB, table: string) {
    await database.sql({
      query: `INSERT INTO ${table} (id, name) VALUES (:id, :name)`,
      params: { id: 2, name: "inserted" },
    });
  },
  expected: [
    { id: 1, name: "original" },
    { id: 2, name: "inserted" },
  ],
}, {
  name: "parameterized update",
  seed: [{ id: 1, name: "original" }],
  async run(database: OracleDB, table: string) {
    await database.sql({
      query: `UPDATE ${table} SET name = :name WHERE id = :id`,
      params: { id: 1, name: "changed" },
    });
  },
  expected: [{ id: 1, name: "changed" }],
}, {
  name: "bare-string delete",
  seed: [{ id: 1, name: "original" }],
  async run(database: OracleDB, table: string) {
    await database.sql(`DELETE FROM ${table} WHERE id = 1`);
  },
  expected: [],
}];

for (const sql_case of sql_cases) {
  tests.case(`direct SQL durably commits ${sql_case.name}`, async assert => {
    const table = `sql_${crypto.randomUUID().slice(0, 8)}`;
    const writer = new OracleDB(config);
    const as = sql_as(table);
    try {
      await writer.schema.create(table, { name: "id", generate: false },
        as.types);
      for (const row of sql_case.seed) await writer.create(as, row);

      await sql_case.run(writer, table);

      const observer = new OracleDB(config);
      try {
        assert(await observer.read(as, { where: {}, sort: { id: "asc" } }))
          .equals(sql_case.expected);
      } finally {
        await observer.close();
      }

      await writer.close();
      const reopened = new OracleDB(config);
      try {
        assert(await reopened.read(as, { where: {}, sort: { id: "asc" } }))
          .equals(sql_case.expected);
      } finally {
        await reopened.close();
      }
    } finally {
      await writer.close();
      const cleanup = new OracleDB(config);
      try {
        await cleanup.schema.delete(table);
      } finally {
        await cleanup.close();
      }
    }
  });
}

const migration_as = (table: string, legacy: boolean) => ({
  table,
  pk: "id",
  generate_pk: false,
  types: {
    id: legacy ? "u16" as const : "string" as const,
    applied: "datetime" as const,
  },
});

type UpgradePlan = Parameters<typeof baseTest.migration.upgrade>[2];

const migration_plan = (): UpgradePlan => ({
  version: 1 as const,
  entries: [1, 2, 3].map((legacy, index) => ({
    file: `${legacy}-migration.ts`,
    legacy,
    id: `0000000${legacy}`,
    parents: index === 0 ? [] : [`0000000${legacy - 1}`],
  })),
});

tests.case("migration conversion survives close with a partial legacy ledger",
  async assert => {
    const table = `upgrade_${crypto.randomUUID().slice(0, 8)}`;
    const conversion_db = new OracleDB(config);
    const legacy = migration_as(table, true);
    const timestamps = [
      new Date("2026-01-01T00:00:00.000Z"),
      new Date("2026-01-02T00:00:00.000Z"),
    ];
    const plan = migration_plan();
    try {
      await conversion_db.schema.create(
        table,
        { name: "id", generate: false },
        legacy.types,
      );
      for (let index = 0; index < timestamps.length; index++) {
        await conversion_db.create(legacy, {
          id: index + 1,
          applied: timestamps[index],
        });
      }

      await baseTest.migration.upgrade(conversion_db, table, plan);

      const reopened = new OracleDB(config);
      try {
        const rows = await reopened.read(migration_as(table, false), {
          where: {},
          sort: { id: "asc" },
        });
        assert(rows.map(row => row.id)).equals(["00000001", "00000002"]);
        assert(rows.map(row => is.date(row.applied)
          ? row.applied.toISOString()
          : "invalid")).equals(timestamps.map(date => date.toISOString()));
        assert(plan.completed).true();
      } finally {
        await reopened.schema.delete(table);
        await reopened.close();
      }
    } finally {
      await conversion_db.close();
    }
  });

tests.case("migration conversion durably resumes an interrupted restore",
  async assert => {
    const table = `resume_${crypto.randomUUID().slice(0, 8)}`;
    const timestamps = [
      "2026-01-01T00:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
    ];
    const ledger = timestamps.map((applied, index) => ({
      legacy: index + 1,
      id: `0000000${index + 1}`,
      applied,
    }));
    const plan: UpgradePlan = {
      ...migration_plan(),
      ledger,
      recovery: { table, token: crypto.randomUUID() },
    };
    const interrupted = new OracleDB(config);
    try {
      const converted = migration_as(table, false);
      await interrupted.schema.create(table, {
        name: "id",
        generate: false,
      }, converted.types);
      await interrupted.create(converted, {
        id: ledger[0].id,
        applied: new Date(ledger[0].applied),
      });
      await baseTest.migration.beginUpgradeRecovery(
        { db: interrupted, table },
        plan.recovery!.token,
      );
      await interrupted.close();

      await baseTest.migration.upgrade(new OracleDB(config), table, plan);

      const reopened = new OracleDB(config);
      try {
        const rows = await reopened.read(converted, {
          where: {},
          sort: { id: "asc" },
        });
        assert(rows.map(row => row.id)).equals(ledger.map(row => row.id));
        assert(rows.map(row => is.date(row.applied)
          ? row.applied.toISOString()
          : "invalid")).equals(timestamps);
        assert(plan.completed).true();
      } finally {
        await reopened.schema.delete(table);
        await reopened.close();
      }
    } finally {
      await interrupted.close();
    }
  });

function transaction_stores(table: string, first: OracleDB, second: OracleDB) {
  const schema = {
    id: store.key.primary(p.string, { generate: false }),
    position: p.u32.sequence(),
    value: p.string,
  };
  return {
    First: store({ table, db: first, schema }),
    Second: store({ table, db: second, schema }),
  };
}

tests.case("scoped writes commit or roll back without early visibility",
  async assert => {
    const table = `tx_${crypto.randomUUID().slice(0, 8)}`;
    const first = new OracleDB(config);
    const second = new OracleDB(config);
    const { First, Second } = transaction_stores(table, first, second);
    try {
      await First.create();
      {
        await using _tx = await first.transaction();
        let missing = "";
        try {
          await First.lock("missing");
        } catch (error) {
          missing = (error as Error).message;
        }
        assert(missing).includes("no record with id = missing");
        await First.insert({ id: "rollback", value: "hidden" });
        assert(await First.count()).equals(1);
        assert(await Second.count()).equals(0);
      }
      assert(await Second.count()).equals(0);

      {
        await using tx = await first.transaction();
        await First.insert({ id: "commit", value: "visible" });
        const locked = await First.lock("commit", { select: ["value"] });
        assert(locked).equals({ value: "visible" });
        await tx.commit();
      }
      assert((await Second.get("commit")).value).equals("visible");
    } finally {
      await first.schema.delete(table);
      await Promise.all([first.close(), second.close()]);
    }
  });

tests.case("scoped batches and sequences share the pinned connection",
  async assert => {
    const table = `tx_seq_${crypto.randomUUID().slice(0, 8)}`;
    const generated_table = `${table}_key`;
    const first = new OracleDB(config);
    const second = new OracleDB(config);
    const { First, Second } = transaction_stores(table, first, second);
    const Generated = store({
      table: generated_table,
      db: first,
      schema: {
        id: store.key.primary(p.u32),
        value: p.string,
      },
    });
    try {
      await First.create();
      await Generated.create();
      {
        await using _tx = await first.transaction();
        const rows = await First.insert([
          { id: "a", value: "first" },
          { id: "b", value: "second" },
        ]);
        assert(rows.map(row => row.position)).equals([1, 2]);
      }

      const outside = await First.insert({ id: "c", value: "outside" });
      assert(outside.position).equals(1);
      assert(await Second.count()).equals(1);

      {
        await using _tx = await first.transaction();
        const generated = await Generated.insert([
          { value: "first" },
          { value: "second" },
        ]);
        assert(generated.map(row => row.id)).equals([1, 2]);
      }
      assert((await Generated.insert({ value: "outside" })).id).equals(1);
    } finally {
      await first.schema.delete(table);
      await first.schema.delete(generated_table);
      await Promise.all([first.close(), second.close()]);
    }
  });

tests.case("row locks remain held until transaction completion",
  async assert => {
    const table = `tx_lock_${crypto.randomUUID().slice(0, 8)}`;
    const first = new OracleDB(config);
    const second = new OracleDB(config);
    const { First, Second } = transaction_stores(table, first, second);
    try {
      await First.create();
      await First.insert({ id: "locked", value: "seed" });

      for (const completion of ["commit", "rollback"] as const) {
        await using first_tx = await first.transaction();
        await First.lock("locked");
        await using second_tx = await second.transaction();
        let acquired = false;
        const waiting = Second.lock("locked").then(() => {
          acquired = true;
        });
        await sleep(50);
        assert(acquired).false();

        if (completion === "commit") await first_tx.commit();
        else await first_tx.end();
        await waiting;
        assert(acquired).true();
        await second_tx.commit();
        await second_tx.end();
        await first_tx.end();
      }
    } finally {
      await first.schema.delete(table);
      await Promise.all([first.close(), second.close()]);
    }
  });

tests.case("commit failure rolls back, releases, and permits retry",
  async assert => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const parent = `tx_parent_${suffix}`;
    const child = `tx_child_${suffix}`;
    const first = new OracleDB(config);
    const second = new OracleDB(config);
    const Child = store({
      table: child,
      db: first,
      schema: {
        id: store.key.primary(p.u32, { generate: false }),
        parent_id: p.u32,
      },
    });
    const Observed = store({
      table: child,
      db: second,
      schema: {
        id: store.key.primary(p.u32, { generate: false }),
        parent_id: p.u32,
      },
    });
    try {
      await first.sql(`CREATE TABLE ${parent} (id NUMBER(10) PRIMARY KEY)`);
      await first.sql(`CREATE TABLE ${child} (
        id NUMBER(10) PRIMARY KEY,
        parent_id NUMBER(10) NOT NULL,
        CONSTRAINT fk_${suffix} FOREIGN KEY (parent_id)
          REFERENCES ${parent}(id) DEFERRABLE INITIALLY DEFERRED
      )`);

      let failed = false;
      try {
        await using tx = await first.transaction();
        await Child.insert({ id: 1, parent_id: 404 });
        await tx.commit();
      } catch {
        failed = true;
      }
      assert(failed).true();
      assert(await Observed.count()).equals(0);

      await using retry = await first.transaction();
      await retry.commit();
    } finally {
      await first.schema.delete(child);
      await first.schema.delete(parent);
      await Promise.all([first.close(), second.close()]);
    }
  });
