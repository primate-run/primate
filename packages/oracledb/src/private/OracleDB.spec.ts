import OracleDB from "#OracleDB";
import baseTest from "@primate/core/db/test";
import testSQL from "@primate/core/db/testSQL";
import is from "@rcompat/is";
import tests from "@rcompat/test";

const config = {
  database: "FREEPDB1",
  username: "primate",
  password: "primate",
};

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
