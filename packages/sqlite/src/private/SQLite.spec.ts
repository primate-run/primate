import SQLite from "#SQLite";
import type { As } from "@primate/core/db";
import baseTest from "@primate/core/db/test";
import testSQL from "@primate/core/db/testSQL";
import testTransaction from "@primate/core/db/testTransaction";
import store from "@primate/core/store";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import test from "@rcompat/test";
import type { Dict } from "@rcompat/type";
import p from "pema";

async function remove_file(path: string) {
  const file = fs.ref(path);
  if (await file.exists()) await file.remove();
}

testTransaction(() => {
  const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
  return {
    first: new SQLite({ database }),
    second: new SQLite({ database }),
    cleanup: () => remove_file(database),
  };
});

test.case("ordinary Store writes never create or alter sequence storage",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const db = new SQLite({ database });
    const table = "plain_numeric";
    const Records = store({
      table, db,
      schema: {
        id: store.key.primary(p.string, { generate: false }),
        number: p.u32,
      },
    });
    try {
      await Records.create();
      {
        await using tx = await db.transaction();
        await Records.insert({ id: "first", number: 7 });
        await tx.commit();
      }
      assert(await db.schema.introspect("__primate_sequences")).equals(null);

      // A published version may have left counters behind. Do not delete or
      // rename them when changing or dropping an unrelated Store table.
      db.client.exec(`CREATE TABLE "__primate_sequences" (
        "id" TEXT PRIMARY KEY, "value" TEXT NOT NULL)`);
      db.client.exec(`INSERT INTO "__primate_sequences"
        ("id", "value") VALUES (?, ?)`, `${table}.number`, "99");
      await db.schema.alter(table, {
        add: {}, drop: [], rename: [["number", "position"]],
      });
      await Records.drop();
      const statement = db.client.prepare(`SELECT "value"
        FROM "__primate_sequences" WHERE "id" = ?`);
      try {
        assert(statement.all(`${table}.number`)).equals([{ value: "99" }]);
      } finally {
        statement.close();
      }
    } finally {
      db.close();
      await remove_file(database);
    }
  });

function transaction_stores(table: string, first: SQLite, second: SQLite) {
  const schema = {
    id: store.key.primary(p.string, { generate: false }),
    value: p.string,
  };
  return {
    First: store({ table, db: first, schema }),
    Second: store({ table, db: second, schema }),
  };
}

test.case("scoped writes isolate, commit, and roll back", async assert => {
  const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
  const first = new SQLite({ database });
  const second = new SQLite({ database });
  const { First, Second } = transaction_stores("tx_items", first, second);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  let outside_done = false;
  const outside = (async () => {
    await wait;
    const count = await First.count();
    outside_done = true;
    return count;
  })();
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

    await using tx = await first.transaction();
    await First.insert({ id: "commit", value: "visible" });
    const locked = await First.lock("commit", { select: ["value"] });
    assert(locked).equals({ value: "visible" });
    release();
    await Promise.resolve();
    assert(outside_done).false();
    await tx.commit();
    await tx.end();
    assert(await outside).equals(1);
    assert((await Second.get("commit")).value).equals("visible");
  } finally {
    release();
    first.close();
    second.close();
    await remove_file(database);
  }
});

test.case("failed rollback closes the client and rejects queued work",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const first = new SQLite({ database });
    const second = new SQLite({ database });
    const { First, Second } = transaction_stores("tx_failed", first, second);
    try {
      await First.create();
      const transaction = await first.transaction();
      await First.insert({ id: "abandoned", value: "uncommitted" });
      const client = first.client;
      const exec = client.exec.bind(client);
      const rollback_error = new Error("rollback failed");
      client.exec = ((query: string, ...params: unknown[]) => {
        if (query === "ROLLBACK") {
          client.exec = exec;
          throw rollback_error;
        }
        return Reflect.apply(exec, client, [query, ...params]);
      }) as typeof client.exec;

      const waiting = First.count().then(
        value => ({ value }),
        error => ({ error }),
      );
      let failure: unknown;
      try {
        await transaction.end();
      } catch (error) {
        failure = error;
      }
      assert(failure).equals(rollback_error);
      assert(await waiting).equals({ error: rollback_error });

      let insert_failure: unknown;
      try {
        await First.insert({ id: "outside", value: "unsafe" });
      } catch (error) {
        insert_failure = error;
      }
      assert(insert_failure).equals(rollback_error);
      assert(await Second.count()).equals(0);
    } finally {
      first.close();
      second.close();
      await remove_file(database);
    }
  });

test.case("scoped batches and generated keys reuse the fence",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const first = new SQLite({ database });
    const second = new SQLite({ database });
    const { First, Second } = transaction_stores("tx_batches", first, second);
    const Generated = store({
      table: "tx_generated",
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
        assert(rows.map(row => row.value)).equals(["first", "second"]);
        const generated = await Generated.insert([
          { value: "first" },
          { value: "second" },
        ]);
        assert(generated.map(row => row.id)).equals([1, 2]);
      }

      assert((await First.insert({ id: "c", value: "outside" })).value)
        .equals("outside");
      assert(await Second.count()).equals(1);
      assert((await Generated.insert({ value: "outside" })).id).equals(1);
    } finally {
      first.close();
      second.close();
      await remove_file(database);
    }
  });

test.case("BEGIN IMMEDIATE fences unrelated work across file instances",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const first = new SQLite({ database });
    const second = new SQLite({ database });
    const First = store({
      table: "tx_first",
      db: first,
      schema: { id: store.key.primary(p.string, { generate: false }) },
    });
    const Second = store({
      table: "tx_second",
      db: second,
      schema: { id: store.key.primary(p.string, { generate: false }) },
    });
    try {
      await First.create();
      await Second.create();
      for (const completion of ["commit", "rollback"] as const) {
        await using first_tx = await first.transaction();
        await First.insert({ id: `held-${completion}` });

        let blocked = false;
        try {
          await second.transaction();
        } catch (error) {
          blocked = (error as Error).message.toLowerCase().includes("locked");
        }
        assert(blocked).true();

        if (completion === "commit") await first_tx.commit();
        else await first_tx.end();
        await first_tx.end();
        await using retry = await second.transaction();
        await Second.insert({ id: `retry-${completion}` });
        await retry.commit();
      }
    } finally {
      first.close();
      second.close();
      await remove_file(database);
    }
  });

test.case("migration status does not create or change its database", async (
  assert,
) => {
  const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
  const file = fs.ref(database);
  const table = "migration";
  const migrations = [{
    id: "00000001",
    name: "first.ts",
    parents: [],
  }];
  const empty = new SQLite({ database });
  let applying: SQLite | undefined;
  let readonly: SQLite | undefined;
  try {
    const pending = await baseTest.migration.status(empty, table, migrations);
    assert(pending.status).equals("pending");
    empty.close();
    assert(await file.exists()).false();

    applying = new SQLite({ database });
    await baseTest.migration.apply(applying, table, migrations);
    applying.close();
    const before = await file.bytes();

    readonly = new SQLite({ database, readonly: true });
    const clean = await baseTest.migration.status(readonly, table, migrations);
    assert(clean.status).equals("clean");
    readonly.close();
    assert(Array.from(await file.bytes())).equals(Array.from(before));
  } finally {
    empty.close();
    applying?.close();
    readonly?.close();
    await remove_file(database);
  }
});

test.case("migration claims are exclusive across database instances",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const first_db = new SQLite({ database });
    const second_db = new SQLite({ database });
    const table = "migration";
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    let runs = 0;
    try {
      const migrations = [{
        id: "00000001",
        name: "first.ts",
        parents: [],
        async run() {
          runs++;
          entered();
          await blocked;
        },
      }];
      const first = baseTest.migration.apply(first_db, table, migrations);
      await started;

      let failed = false;
      try {
        await baseTest.migration.apply(second_db, table, migrations);
      } catch (error) {
        failed = true;
        assert((error as Error).message).includes("is locked since");
      }
      assert(failed).true();
      assert(runs).equals(1);

      release();
      await first;
      const retry = await baseTest.migration.apply(
        second_db,
        table,
        migrations,
      );
      assert(retry.newly_applied).equals([]);
      assert(runs).equals(1);
    } finally {
      release();
      first_db.close();
      second_db.close();
      await remove_file(database);
    }
  });

test.case("migration conversion excludes apply and another conversion",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const table = "migration_upgrade";
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });

    class PausedSQLite extends SQLite {
      override get schema() {
        const schema = super.schema;
        return {
          ...schema,
          create: async (...args: Parameters<typeof schema.create>) => {
            await schema.create(...args);
            if (args[0] === table && args[2].id === "string") {
              entered();
              await blocked;
            }
          },
        };
      }
    }

    const plan: Parameters<typeof baseTest.migration.upgrade>[2] = {
      version: 1 as const,
      entries: [1, 2].map((legacy, index) => ({
        file: `${legacy}-migration.ts`,
        legacy,
        id: `0000000${legacy}`,
        parents: index === 0 ? [] : [`0000000${legacy - 1}`],
      })),
    };
    const legacy = {
      table,
      pk: "id",
      generate_pk: false,
      types: { id: "u16", applied: "datetime" },
    } as const;
    const seed = new SQLite({ database });
    const converting = new PausedSQLite({ database });
    const applying = new SQLite({ database });
    const overlapping = new SQLite({ database });
    let runs = 0;
    let first: Promise<void> | undefined;
    try {
      await seed.schema.create(table, { name: "id", generate: false },
        legacy.types);
      await seed.create(legacy, {
        id: 1,
        applied: new Date("2026-01-01T00:00:00.000Z"),
      });
      await seed.create(legacy, {
        id: 2,
        applied: new Date("2026-01-02T00:00:00.000Z"),
      });
      seed.close();

      first = baseTest.migration.upgrade(converting, table, plan);
      await started;

      const migrations = plan.entries.map(entry => ({
        ...entry,
        name: entry.file,
        run() {
          runs++;
        },
      }));
      for (const operation of [
        () => baseTest.migration.apply(applying, table, migrations),
        () => baseTest.migration.upgrade(overlapping, table, plan),
      ]) {
        let message = "";
        try {
          await operation();
        } catch (error) {
          message = (error as Error).message;
        }
        assert(message).includes("is locked since");
      }
      assert(runs).equals(0);

      release();
      await first;
      first = undefined;

      const reopened = new SQLite({ database });
      const rows = await reopened.read({
        table,
        pk: "id",
        generate_pk: false,
        types: { id: "string", applied: "datetime" },
      }, { where: {}, sort: { id: "asc" } });
      assert(rows.map(row => row.id)).equals(["00000001", "00000002"]);
      assert(rows.map(row => is.date(row.applied)
        ? row.applied.toISOString()
        : "invalid")).equals([
        "2026-01-01T00:00:00.000Z",
        "2026-01-02T00:00:00.000Z",
      ]);
      reopened.close();
    } finally {
      release();
      await first?.catch(() => undefined);
      seed.close();
      converting.close();
      applying.close();
      overlapping.close();
      await remove_file(database);
    }
  });

for (const failure_index of [0, 1]) {
  test.case(`upgrade recovery blocks apply after restore ${failure_index}`,
    async assert => {
      const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
      const table = `migration_recovery_${failure_index}`;
      const plan: Parameters<typeof baseTest.migration.upgrade>[2] = {
        version: 1,
        entries: [1, 2].map((legacy, index) => ({
          file: `${legacy}-migration.ts`,
          legacy,
          id: `0000000${legacy}`,
          parents: index === 0 ? [] : [`0000000${legacy - 1}`],
        })),
      };
      const legacy = {
        table,
        pk: "id",
        generate_pk: false,
        types: { id: "u16", applied: "datetime" },
      } as const;

      class FailingSQLite extends SQLite {
        #restored = 0;

        override async create<O extends Dict>(as: As, record: Dict) {
          if (
            as.table === table && is.string(record.id) &&
            this.#restored === failure_index
          ) {
            throw new Error("forced restore failure");
          }
          if (as.table === table && is.string(record.id)) this.#restored++;
          return await super.create<O>(as, record);
        }
      }

      const seed = new SQLite({ database });
      try {
        await seed.schema.create(table, { name: "id", generate: false },
          legacy.types);
        await seed.create(legacy, {
          id: 1,
          applied: new Date("2026-01-01T00:00:00.000Z"),
        });
        await seed.create(legacy, {
          id: 2,
          applied: new Date("2026-01-02T00:00:00.000Z"),
        });
        seed.close();

        let conversion_failed = false;
        try {
          await baseTest.migration.upgrade(
            new FailingSQLite({ database }),
            table,
            plan,
          );
        } catch {
          conversion_failed = true;
        }
        assert(conversion_failed).true();

        let runs = 0;
        const migrations = plan.entries.map(entry => ({
          ...entry,
          name: entry.file,
          run() {
            runs++;
          },
        }));
        let message = "";
        try {
          await baseTest.migration.apply(
            new SQLite({ database }),
            table,
            migrations,
          );
        } catch (error) {
          message = (error as Error).message;
        }
        assert(message).includes("upgrade recovery");
        assert(runs).equals(0);

        await baseTest.migration.upgrade(
          new SQLite({ database }),
          table,
          plan,
        );
        const applied = await baseTest.migration.apply(
          new SQLite({ database }),
          table,
          migrations,
        );
        assert(applied.newly_applied).equals([]);
        assert(runs).equals(0);
      } finally {
        seed.close();
        await remove_file(database);
      }
    });
}

test.case("conversion preserves a populated target without an id column",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const table = "migration_wrong_target";
    const wrong = {
      table,
      pk: "key",
      generate_pk: false,
      types: { key: "u16", payload: "string" },
    } as const;
    const plan: Parameters<typeof baseTest.migration.upgrade>[2] = {
      version: 1,
      entries: [{
        file: "1-migration.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }],
    };
    const seed = new SQLite({ database });
    try {
      await seed.schema.create(table, { name: "key", generate: false },
        wrong.types);
      await seed.create(wrong, {
        key: 1,
        payload: "must survive invalid migration target",
      });
      const original_schema = await seed.schema.introspect(table, "id");
      seed.close();

      let message = "";
      try {
        await baseTest.migration.upgrade(
          new SQLite({ database }),
          table,
          plan,
        );
      } catch (error) {
        message = (error as Error).message;
      }
      assert(message).includes("does not expose a supported ID column");
      assert(plan.completed).undefined();
      assert(plan.ledger).undefined();

      const reopened = new SQLite({ database });
      const schema = await reopened.schema.introspect(table, "id");
      assert(schema).equals(original_schema);
      assert(await reopened.read(wrong, { where: {} })).equals([{
        key: 1,
        payload: "must survive invalid migration target",
      }]);
      reopened.close();
    } finally {
      seed.close();
      await remove_file(database);
    }
  });

test.case("conversion preserves a populated schema-less target",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const table = "migration_unmapped_target";
    const plan: Parameters<typeof baseTest.migration.upgrade>[2] = {
      version: 1,
      entries: [{
        file: "1-migration.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }],
    };
    const seed = new SQLite({ database });
    try {
      await seed.sql(
        `CREATE TABLE ${table} (` +
        "key VARCHAR(100) PRIMARY KEY, payload VARCHAR(100))",
      );
      await seed.sql(
        `INSERT INTO ${table} VALUES ('1', 'preserve me')`,
      );
      assert(await seed.schema.introspect(table, "id")).equals({});
      seed.close();

      let message = "";
      try {
        await baseTest.migration.upgrade(
          new SQLite({ database }),
          table,
          plan,
        );
      } catch (error) {
        message = (error as Error).message;
      }
      assert(message).includes("does not expose a supported ID column");
      assert(plan.completed).undefined();
      assert(plan.ledger).undefined();

      const reopened = new SQLite({ database });
      assert(await reopened.schema.introspect(table, "id")).equals({});
      assert(await reopened.read({
        table,
        pk: "key",
        generate_pk: false,
        types: { key: "string", payload: "string" },
      }, { where: {} })).equals([{
        key: "1",
        payload: "preserve me",
      }]);
      reopened.close();
    } finally {
      seed.close();
      await remove_file(database);
    }
  });

test.case("conversion preserves an unrecognized populated id type",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const table = "migration_wrong_id";
    const wrong = {
      table,
      pk: "id",
      generate_pk: false,
      types: { id: "f64", applied: "datetime" },
    } as const;
    const applied = new Date("2026-01-01T00:00:00.000Z");
    const plan: Parameters<typeof baseTest.migration.upgrade>[2] = {
      version: 1,
      entries: [{
        file: "1-migration.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }],
    };
    const seed = new SQLite({ database });
    try {
      await seed.schema.create(table, { name: "id", generate: false },
        wrong.types);
      await seed.create(wrong, { id: 1.5, applied });
      const original_schema = await seed.schema.introspect(table, "id");
      seed.close();

      let message = "";
      try {
        await baseTest.migration.upgrade(
          new SQLite({ database }),
          table,
          plan,
        );
      } catch (error) {
        message = (error as Error).message;
      }
      assert(message).includes("unsupported type f32, f64");
      assert(plan.completed).undefined();
      assert(plan.ledger).undefined();

      const reopened = new SQLite({ database });
      assert(await reopened.schema.introspect(table, "id"))
        .equals(original_schema);
      const rows = await reopened.read(wrong, { where: {} });
      assert(rows.map(row => ({
        id: row.id,
        applied: is.date(row.applied) ? row.applied.toISOString() : "invalid",
      }))).equals([{
        id: 1.5,
        applied: applied.toISOString(),
      }]);
      reopened.close();
    } finally {
      seed.close();
      await remove_file(database);
    }
  });

test.case("completed conversion revalidates a restored numeric ledger",
  async assert => {
    const database = `/tmp/opencode/primate-sqlite-${crypto.randomUUID()}.db`;
    const table = "migration_restored";
    const legacy = {
      table,
      pk: "id",
      generate_pk: false,
      types: { id: "u16", applied: "datetime" },
    } as const;
    const plan: Parameters<typeof baseTest.migration.upgrade>[2] = {
      version: 1 as const,
      entries: [{
        file: "1-migration.ts",
        legacy: 1,
        id: "00000001",
        parents: [],
      }],
    };
    const first = new SQLite({ database });
    try {
      await first.schema.create(table, { name: "id", generate: false },
        legacy.types);
      await first.create(legacy, {
        id: 1,
        applied: new Date("2020-01-01T00:00:00.000Z"),
      });
      await baseTest.migration.upgrade(first, table, plan);
      assert(plan.completed).true();

      const restored = new SQLite({ database });
      await restored.schema.delete(table);
      await restored.schema.create(table, { name: "id", generate: false },
        legacy.types);
      await restored.create(legacy, {
        id: 1,
        applied: new Date("2021-01-01T00:00:00.000Z"),
      });
      restored.close();

      await baseTest.migration.upgrade(new SQLite({ database }), table, plan);
      const reopened = new SQLite({ database });
      const rows = await reopened.read({
        table,
        pk: "id",
        generate_pk: false,
        types: { id: "string", applied: "datetime" },
      }, { where: {} });
      assert(rows.map(row => row.id)).equals(["00000001"]);
      assert(rows.map(row => is.date(row.applied)
        ? row.applied.toISOString()
        : "invalid")).equals(["2021-01-01T00:00:00.000Z"]);
      reopened.close();
    } finally {
      first.close();
      await remove_file(database);
    }
  });

test.case("failed batch does not roll back an overlapping insert", async assert => {
  const overlap = new SQLite({ database: ":memory:" });
  const as = {
    table: "overlap",
    pk: "id",
    generate_pk: true,
    types: {
      id: p.u32.datatype,
      name: p.string.datatype,
      payload: p.blob.datatype,
    },
  } as const;
  let binding_started!: () => void;
  let release_binding!: () => void;
  const started = new Promise<void>(resolve => { binding_started = resolve; });
  const blocked = new Promise<void>(resolve => { release_binding = resolve; });

  class PausedBlob extends Blob {
    async arrayBuffer() {
      binding_started();
      await blocked;
      return await super.arrayBuffer();
    }
  }

  await overlap.schema.create(as.table, { name: "id", generate: true }, as.types);
  try {
    const batch = overlap.createMany(as, [
      { id: 1, name: "first", payload: new PausedBlob(["first"]) },
      { id: 1, name: "duplicate", payload: new Blob(["duplicate"]) },
    ]).then(() => false, () => true);
    await started;

    const independent = overlap.create(as, { name: "independent" });
    await new Promise(resolve => setTimeout(resolve, 0));
    release_binding();

    assert(await batch).true();
    const inserted = await independent;
    assert(inserted.name).equals("independent");
    const rows = await overlap.read(as, { where: {} });
    assert(rows.map(row => row.name)).equals(["independent"]);
  } finally {
    release_binding();
    await overlap.schema.delete(as.table);
    overlap.close();
  }
});

baseTest(new SQLite());

const db = new SQLite({ database: ":memory:" }, { debug: true });

function normalize(sql: string) {
  return sql.replace(/\s+/g, " ").trim();
}

testSQL(db, setup => {
  const { test, $, users, posts, transactions, query_equals } = setup;

  query_equals("select all",
    () => db.read(users, { where: {} }),
    "SELECT * FROM `users`",
  );

  query_equals("select with fields",
    () => db.read(users, { where: {}, fields: ["name", "age"] }),
    "SELECT `name`, `age` FROM `users`",
  );

  query_equals("where equality",
    () => db.read(users, { where: { name: "bob" } }),
    "SELECT * FROM `users` WHERE `name` = $name",
  );

  query_equals("where multiple fields",
    () => db.read(users, { where: { name: "bob", age: 25 } }),
    "SELECT * FROM `users` WHERE `name` = $name AND `age` = $age",
  );

  query_equals("where null",
    () => db.read(users, { where: { name: null } }),
    "SELECT * FROM `users` WHERE `name` IS NULL",
  );

  query_equals("where $ne",
    () => db.read(users, { where: { age: { $ne: 30 } } }),
    "SELECT * FROM `users` WHERE `age` != $age__ne",
  );

  query_equals("where $gt",
    () => db.read(users, { where: { age: { $gt: 18 } } }),
    "SELECT * FROM `users` WHERE `age` > $age__gt",
  );

  query_equals("where $gte + $lt",
    () => db.read(users, { where: { age: { $gte: 18, $lt: 65 } } }),
    "SELECT * FROM `users` WHERE `age` >= $age__gte AND `age` < $age__lt",
  );

  query_equals("sort asc",
    () => db.read(users, { where: {}, sort: { name: "asc" } }),
    "SELECT * FROM `users` ORDER BY `name` ASC",
  );

  query_equals("sort desc",
    () => db.read(users, { where: {}, sort: { age: "desc" } }),
    "SELECT * FROM `users` ORDER BY `age` DESC",
  );

  query_equals("limit",
    () => db.read(users, { where: {}, limit: 10 }),
    "SELECT * FROM `users` LIMIT 10",
  );

  query_equals("where + sort + limit",
    () => db.read(users, {
      where: { age: { $gt: 21 } },
      sort: { name: "asc" },
      limit: 5,
    }),
    "SELECT * FROM `users` WHERE `age` > $age__gt ORDER BY `name` ASC LIMIT 5",
  );

  // LIKE -> GLOB
  // SQLite uses GLOB for case-sensitive, LIKE for case-insensitive patterns

  test.case("$like uses GLOB", async assert => {
    await $(async () => {
      await db.read(users, { where: { name: { $like: "bob%" } } });
      assert(db.explain.users.query).includes("GLOB");
    });
  });

  test.case("$ilike uses LOWER + LIKE", async assert => {
    await $(async () => {
      await db.read(users, { where: { name: { $ilike: "bob%" } } });
      assert(db.explain.users.query).includes("LOWER");
      assert(db.explain.users.query).includes("LIKE");
    });
  });

  // BIGINT AS TEXT
  // We stores u64/u128/i128 as TEXT, lexicographic comparison fails: "9" > "10"
  // Compare LENGTH first: longer string = larger number

  test.case("u128 $gt uses LENGTH comparison", async assert => {
    await $(async () => {
      await db.read(transactions, { where: { amount: { $gt: 1000n } } });
      assert(db.explain.transactions.query).includes("LENGTH(");
    });
  });

  test.case("u64 pk $gte uses LENGTH comparison", async assert => {
    await $(async () => {
      await db.read(transactions, { where: { id: { $gte: 100n } } });
      assert(db.explain.transactions.query).includes("LENGTH(");
    });
  });

  // QUERY PLAN

  test.case("plan: table scan without index", async assert => {
    await $(async () => {
      await db.read(users, { where: { name: "bob" } });
      assert(db.explain.users.plans.some(plan => plan.includes("SCAN"))).true();
    });
  });

  test.case("plan: pk lookup uses index", async assert => {
    await $(async () => {
      await db.read(users, { where: { id: 1 } });
      const plans = db.explain.users.plans;
      assert(plans.some(plan => plan.includes("SEARCH"))).true();
      assert(plans.some(plan => plan.includes("PRIMARY"))).true();
    });
  });

  // RELATION STRATEGY
  //
  // two strategies for loading relations:
  //
  // JOIN (single query):
  //   SELECT ... FROM parent LEFT JOIN child ON ...
  //   Used when: single many-relation, no limit, no sort, no where
  //
  // PHASED (two queries):
  //   1. SELECT ... FROM parent
  //   2. SELECT ... FROM child WHERE fk IN (...) + optional window function
  //   Used when: limit, sort, where, or kind=one

  test.case("join: simple many-relation", async assert => {
    await $(async () => {
      await db.create(users, { id: 1, name: "bob", age: 30 });
      await db.create(posts, { id: 1, user_id: 1, title: "post" });

      await db.read(users, {
        where: { id: 1 },
        with: {
          posts: {
            as: posts,
            kind: "many",
            fk: "user_id",
            reverse: false,
            where: {},
          },
        },
      });

      assert(db.explain.users.query).includes("LEFT JOIN");
      assert(db.explain.posts).equals(undefined); // no second query
    });
  });

  test.case("join: field projection", async assert => {
    await $(async () => {
      await db.create(users, { id: 1, name: "bob", age: 30 });
      await db.create(posts, { id: 1, user_id: 1, title: "post" });

      await db.read(users, {
        where: { id: 1 },
        with: {
          posts: {
            as: posts,
            kind: "many",
            fk: "user_id",
            reverse: false,
            where: {},
            fields: ["title"],
          },
        },
      });

      const q = db.explain.users.query;
      assert(q).includes("LEFT JOIN");
      assert(q).includes("`title`");
      assert(q).includes("`user_id`");
    });
  });

  test.case("phased: where triggers IN clause", async assert => {
    await $(async () => {
      await db.create(users, { id: 1, name: "bob", age: 30 });
      await db.create(posts, { id: 1, user_id: 1, title: "hello" });

      await db.read(users, {
        where: { id: 1 },
        with: {
          posts: {
            as: posts,
            kind: "many",
            fk: "user_id",
            reverse: false,
            where: { title: "hello" },
          },
        },
      });

      assert(db.explain.posts.query).includes("IN (");
      assert(db.explain.posts.query).includes("`title` = $title");
    });
  });

  test.case("phased: sort triggers IN clause", async assert => {
    await $(async () => {
      await db.create(users, { id: 1, name: "bob", age: 30 });
      await db.create(posts, { id: 1, user_id: 1, title: "post" });

      await db.read(users, {
        where: { id: 1 },
        with: {
          posts: {
            as: posts,
            kind: "many",
            fk: "user_id",
            reverse: false,
            where: {},
            sort: { title: "desc" },
          },
        },
      });

      assert(db.explain.posts.query).includes("IN (");
      assert(db.explain.posts.query).includes("`title` DESC");
    });
  });

  test.case("phased: limit triggers window function", async assert => {
    await $(async () => {
      await db.create(users, { id: 1, name: "bob", age: 30 });
      await db.create(posts, { id: 1, user_id: 1, title: "p1" });
      await db.create(posts, { id: 2, user_id: 1, title: "p2" });

      await db.read(users, {
        where: { id: 1 },
        with: {
          posts: {
            as: posts,
            kind: "many",
            fk: "user_id",
            reverse: false,
            where: {},
            limit: 1,
          },
        },
      });

      const q = db.explain.posts.query;
      assert(q).includes("ROW_NUMBER()");
      assert(q).includes("PARTITION BY");
    });
  });

  test.case("phased: kind=one triggers window function", async assert => {
    await $(async () => {
      await db.create(users, { id: 1, name: "bob", age: 30 });
      await db.create(posts, { id: 1, user_id: 1, title: "p1" });
      await db.create(posts, { id: 2, user_id: 1, title: "p2" });

      await db.read(users, {
        where: { id: 1 },
        with: {
          posts: {
            as: posts,
            kind: "one",
            fk: "user_id",
            reverse: false,
            where: {},
          },
        },
      });

      assert(db.explain.posts.query).includes("ROW_NUMBER()");
    });
  });

  // WINDOW FUNCTION CORRECTNESS
  //
  // ROW_NUMBER() OVER (PARTITION BY fk ORDER BY ...) must use relation sort,
  // not the partition key, to rank children correctly
  test.case("window: ORDER BY uses relation sort", async assert => {
    await $(async () => {
      await db.create(users, { id: 1, name: "bob", age: 30 });
      await db.create(posts, { id: 1, user_id: 1, title: "z-last" });
      await db.create(posts, { id: 2, user_id: 1, title: "a-first" });

      await db.read(users, {
        where: { id: 1 },
        with: {
          posts: {
            as: posts,
            kind: "many",
            fk: "user_id",
            reverse: false,
            where: {},
            sort: { title: "asc" },
            limit: 1,
          },
        },
      });

      const q = normalize(db.explain.posts.query);
      const pattern = /ROW_NUMBER\(\)\s+OVER\s*\(\s*PARTITION\s+BY\s+`user_id`\s+ORDER\s+BY\s+`title`\s+ASC/i;
      assert(pattern.test(q)).true();
    });
  });

  test.case("window: limit + sort returns correct row", async assert => {
    await $(async () => {
      await db.create(users, { id: 1, name: "bob", age: 30 });
      await db.create(posts, { id: 1, user_id: 1, title: "z-last" });
      await db.create(posts, { id: 2, user_id: 1, title: "a-first" });

      const rows = await db.read(users, {
        where: { id: 1 },
        with: {
          posts: {
            as: posts,
            kind: "many",
            fk: "user_id",
            reverse: false,
            where: {},
            sort: { title: "asc" },
            limit: 1,
          },
        },
      }) as { posts: { title: string }[] }[];

      assert(rows[0].posts.length).equals(1);
      assert(rows[0].posts[0].title).equals("a-first");
    });
  });

  test.case("ddl with no input or output", async assert => {
    await $(async () => {
      await db.sql("CREATE INDEX IF NOT EXISTS idx_users_name ON users (name)");
      assert(true).equals(true);
    });
  });
});
