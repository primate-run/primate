import PostgreSQL from "#PostgreSQL";
import typemap from "#typemap";
import db_errors from "@primate/core/db/errors";
import baseTest from "@primate/core/db/test";
import testFork from "@primate/core/db/testFork";
import testSQL from "@primate/core/db/testSQL";
import testTransaction from "@primate/core/db/testTransaction";
import store from "@primate/core/store";
import test from "@rcompat/test";
import type { JSONValue } from "@rcompat/type";
import p from "pema";
import postgres from "postgres";
import is from "@rcompat/is";

const Code = db_errors.Code;

const config = {
  database: "primate",
  port: 15432,
  username: "primate",
  password: "primate",
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function gate() {
  let open!: () => void;
  const opened = new Promise<void>(resolve => { open = resolve; });
  return { open, opened };
}

test.case("preserves postgres.js pool defaults", async assert => {
  const adapter = new PostgreSQL(config);
  const direct = postgres({
    db: config.database,
    port: config.port,
    user: config.username,
    pass: config.password,
  });

  assert([
    adapter.client.options.max,
    adapter.client.options.connect_timeout,
    adapter.client.options.idle_timeout,
  ]).equals([
    direct.options.max,
    direct.options.connect_timeout,
    direct.options.idle_timeout,
  ]);

  await Promise.all([adapter.close(), direct.end()]);
});

test.case("validates constructor and fork pool controls", async assert => {
  const invalid = [
    { max: 0 },
    { max: 1.5 },
    { max: 65_536 },
    { connectTimeout: 0 },
    { connectTimeout: 2_147_483_648 },
    { idleTimeout: -1 },
    { idleTimeout: 2_147_483_648 },
  ];

  for (const pool of invalid) {
    assert(() => new PostgreSQL({ ...config, pool })).throws(Error);
  }

  const parent = new PostgreSQL(config);
  try {
    for (const pool of invalid) {
      assert(() => parent.fork({ pool })).throws(Error);
    }
  } finally {
    await parent.close();
  }
});

test.case("fork inherits connection and pool settings", async assert => {
  const parent = new PostgreSQL({
    ...config,
    pool: { max: 2, connectTimeout: 3_000, idleTimeout: 1_000 },
  });
  const child = parent.fork({ pool: { max: 1 } });

  assert([
    child.client.options.database,
    child.client.options.host,
    child.client.options.port,
    child.client.options.user,
    child.client.options.max,
    child.client.options.connect_timeout,
    child.client.options.idle_timeout,
  ]).equals([
    parent.client.options.database,
    parent.client.options.host,
    parent.client.options.port,
    parent.client.options.user,
    1,
    3,
    1,
  ]);

  await Promise.all([parent.close(), child.close()]);
});

test.case("fork owns an independent pool and close", async assert => {
  const parent = new PostgreSQL({ ...config, pool: { max: 1 } });
  const child = parent.fork();

  try {
    await parent.client.begin(async parent_sql => {
      const [parent_row] = await parent_sql.unsafe<{ pid: number }[]>(
        "SELECT pg_backend_pid()::int AS pid",
      );
      const [child_row] = await child.client.unsafe<{ pid: number }[]>(
        "SELECT pg_backend_pid()::int AS pid",
      );
      assert(child_row.pid === parent_row.pid).false();
    });

    await child.close();
    const [row] = await parent.client.unsafe<{ value: number }[]>(
      "SELECT 1::int AS value",
    );
    assert(row.value).equals(1);
  } finally {
    await parent.close();
  }
});

test.case("pool max bounds queued work under contention", async assert => {
  const bounded = new PostgreSQL({ ...config, pool: { max: 1 } });
  const started = gate();
  const release = gate();

  try {
    const holder = bounded.client.begin(async sql => {
      await sql.unsafe("SELECT 1");
      started.open();
      await release.opened;
    });
    await started.opened;

    let completed = false;
    const queued = bounded.client.unsafe("SELECT 1").then(() => {
      completed = true;
    });
    await sleep(50);
    assert(completed).false();

    release.open();
    await Promise.all([holder, queued]);
    assert(completed).true();
  } finally {
    release.open();
    await bounded.close();
  }
});

test.case("independent pools contend on advisory locks", async assert => {
  const first = new PostgreSQL({ ...config, pool: { max: 1 } });
  const second = first.fork();
  const locked = gate();
  const release = gate();
  const key = 100_100;

  try {
    const holder = first.client.begin(async sql => {
      await sql.unsafe("SELECT pg_advisory_xact_lock($1, $2)", [100, key]);
      locked.open();
      await release.opened;
    });
    await locked.opened;

    const unavailable = await second.client.begin(async sql => {
      const [row] = await sql.unsafe<{ acquired: boolean }[]>(
        "SELECT pg_try_advisory_xact_lock($1, $2) AS acquired",
        [100, key],
      );
      return row.acquired;
    });
    assert(unavailable).false();

    release.open();
    await holder;
    await first.close();

    const available = await second.client.begin(async sql => {
      const [row] = await sql.unsafe<{ acquired: boolean }[]>(
        "SELECT pg_try_advisory_xact_lock($1, $2) AS acquired",
        [100, key],
      );
      return row.acquired;
    });
    assert(available).true();
    assert((await second.client.unsafe("SELECT 1")).length).equals(1);
  } finally {
    release.open();
    await Promise.all([
      first.close().catch(() => undefined),
      second.close().catch(() => undefined),
    ]);
  }
});

test.case("JSONB unbind preserves driver-parsed values", assert => {
  const values: JSONValue[] = [
    { jobs: [{ id: 14, status: "running" }] },
    [1, "two", false],
    "string",
    '{"json":"looking string"}',
    42,
    true,
  ];
  const json = typemap.json as { unbind(value: JSONValue): JSONValue };

  for (const value of values) assert(json.unbind(value)).equals(value);
});

function transaction_stores(
  table: string,
  first: PostgreSQL,
  second: PostgreSQL,
) {
  const schema = {
    id: store.key.primary(p.string, { generate: false }),
    position: p.u32.sequence(),
    value: p.string,
    data: p.json().optional(),
  };
  return {
    First: store({ table, db: first, schema }),
    Second: store({ table, db: second, schema }),
  };
}

test.case("scoped writes commit or roll back without early visibility",
  async assert => {
    const table = `tx_${crypto.randomUUID().slice(0, 8)}`;
    const first = new PostgreSQL(config);
    const second = new PostgreSQL(config);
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
        await First.insert({
          id: "rollback",
          value: "hidden",
          data: { nested: [1, true] },
        });
        assert(await First.count()).equals(1);
        assert(await Second.count()).equals(0);
      }
      assert(await Second.count()).equals(0);

      {
        await using tx = await first.transaction();
        await First.insert({
          id: "commit",
          value: "visible",
          data: ["native", { jsonb: true }],
        });
        const locked = await First.lock("commit", { select: ["value"] });
        assert(locked).equals({ value: "visible" });
        await tx.commit();
      }
      const committed = await Second.get("commit");
      assert(committed.value).equals("visible");
      assert(committed.data).equals(["native", { jsonb: true }]);
    } finally {
      await first.schema.delete(table);
      await Promise.all([first.close(), second.close()]);
    }
  });

test.case("scoped batches, keys, and sequences use a pool of one",
  async assert => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const table = `tx_seq_${suffix}`;
    const generated_table = `tx_key_${suffix}`;
    const bigint_table = `tx_big_${suffix}`;
    const first = new PostgreSQL({ ...config, pool: { max: 1 } });
    const second = new PostgreSQL(config);
    const { First, Second } = transaction_stores(table, first, second);
    const Generated = store({
      table: generated_table,
      db: first,
      schema: {
        id: store.key.primary(p.u32),
        value: p.string,
      },
    });
    const Bigint = store({
      table: bigint_table,
      db: first,
      schema: {
        id: store.key.primary(p.u64),
        value: p.string,
      },
    });
    try {
      await First.create();
      await Generated.create();
      await Bigint.create();
      {
        await using _tx = await first.transaction();
        const rows = await First.insert([
          { id: "a", value: "first" },
          { id: "b", value: "second" },
        ]);
        assert(rows.map(row => row.position)).equals([1, 2]);
        const generated = await Generated.insert([
          { value: "first" },
          { value: "second" },
        ]);
        assert(generated.map(row => row.id)).equals([1, 2]);
        const bigint = await Bigint.insert([
          { value: "first" },
          { value: "second" },
        ]);
        assert(bigint.map(row => row.id)).equals([1n, 2n]);
      }

      assert((await First.insert({ id: "c", value: "outside" })).position)
        .equals(1);
      assert(await Second.count()).equals(1);
      assert((await Generated.insert({ value: "outside" })).id > 2).true();
      assert((await Bigint.insert({ value: "outside" })).id).equals(1n);
    } finally {
      await first.schema.delete(table);
      await first.schema.delete(generated_table);
      await first.schema.delete(bigint_table);
      await Promise.all([first.close(), second.close()]);
    }
  });

test.case("row writers contend in either pool order", async assert => {
  const table = `tx_lock_${crypto.randomUUID().slice(0, 8)}`;
  const first = new PostgreSQL(config);
  const second = new PostgreSQL(config);
  const { First, Second } = transaction_stores(table, first, second);
  try {
    await First.create();
    await First.insert({ id: "locked", value: "seed" });

    for (const [holder_db, holder, waiter_db, waiter] of [
      [first, First, second, Second],
      [second, Second, first, First],
    ] as const) {
      for (const completion of ["commit", "rollback"] as const) {
        await using holder_tx = await holder_db.transaction();
        await holder.lock("locked");
        await using waiter_tx = await waiter_db.transaction();
        let acquired = false;
        const waiting = waiter.lock("locked").then(() => {
          acquired = true;
        });
        await sleep(50);
        assert(acquired).false();
        if (completion === "commit") await holder_tx.commit();
        else await holder_tx.end();
        await waiting;
        assert(acquired).true();
        await waiter_tx.commit();
        await waiter_tx.end();
        await holder_tx.end();
      }
    }
  } finally {
    await first.schema.delete(table);
    await Promise.all([first.close(), second.close()]);
  }
});

test.case("NO KEY UPDATE permits concurrent foreign-key inserts",
  async assert => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const parent = `tx_parent_${suffix}`;
    const child = `tx_child_${suffix}`;
    const first = new PostgreSQL(config);
    const second = new PostgreSQL(config);
    const Parent = store({
      table: parent,
      db: first,
      schema: { id: store.key.primary(p.u32, { generate: false }) },
    });
    try {
      await Parent.create();
      await first.sql(`CREATE TABLE ${child} (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER NOT NULL REFERENCES ${parent}(id)
      )`);
      await Parent.insert({ id: 1 });
      await using tx = await first.transaction();
      await Parent.lock(1);

      let inserted = false;
      await second.sql(
        `INSERT INTO ${child} (id, parent_id) VALUES (1, 1)`,
      ).then(() => { inserted = true; });
      assert(inserted).true();
      await tx.commit();
    } finally {
      await first.schema.delete(child);
      await first.schema.delete(parent);
      await Promise.all([first.close(), second.close()]);
    }
  });

test.case("failed commit releases the connection and permits retry",
  async assert => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const parent = `tx_fail_parent_${suffix}`;
    const child = `tx_fail_child_${suffix}`;
    const first = new PostgreSQL({ ...config, pool: { max: 1 } });
    const observer = new PostgreSQL(config);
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
      db: observer,
      schema: {
        id: store.key.primary(p.u32, { generate: false }),
        parent_id: p.u32,
      },
    });
    try {
      await first.sql(`CREATE TABLE ${parent} (id INTEGER PRIMARY KEY)`);
      await first.sql(`CREATE TABLE ${child} (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER NOT NULL,
        CONSTRAINT fk_${suffix} FOREIGN KEY (parent_id)
          REFERENCES ${parent}(id) DEFERRABLE INITIALLY DEFERRED
      )`);
      await first.sql(`INSERT INTO ${parent} (id) VALUES (1)`);
      const tx = await first.transaction();
      await Child.insert({ id: 1, parent_id: 404 });
      let failed = false;
      try {
        await tx.commit();
      } catch {
        failed = true;
      }
      assert(failed).true();
      let escaped = false;
      try {
        await Child.insert({ id: 2, parent_id: 1 });
        escaped = true;
      } catch {
        // The terminal scoped executor must reject this write.
      }
      assert(escaped).false();
      assert(await Observed.count()).equals(0);
      const [borrowed] = await first.client.unsafe<{ value: number }[]>(
        "SELECT 1::int AS value",
      );
      assert(borrowed.value).equals(1);
      await tx.end();

      await using retry = await first.transaction();
      await retry.commit();
    } finally {
      await first.schema.delete(child);
      await first.schema.delete(parent);
      await Promise.all([first.close(), observer.close()]);
    }
  });

test.case("connection loss rejects commit and replaces the pinned connection",
  async assert => {
    const table = `tx_loss_${crypto.randomUUID().slice(0, 8)}`;
    const first = new PostgreSQL({ ...config, pool: { max: 1 } });
    const controller = new PostgreSQL(config);
    const Items = store({
      table,
      db: first,
      schema: {
        id: store.key.primary(p.u32, { generate: false }),
        value: p.string,
      },
    });
    const Observed = store({
      table,
      db: controller,
      schema: {
        id: store.key.primary(p.u32, { generate: false }),
        value: p.string,
      },
    });
    try {
      await Items.create();
      const tx = await first.transaction();
      await Items.insert({ id: 1, value: "lost" });
      const [session] = await controller.client.unsafe<{ pid: number }[]>(
        `SELECT pid FROM pg_stat_activity
         WHERE datname = current_database()
           AND state = 'idle in transaction'
           AND query LIKE $1
         ORDER BY query_start DESC LIMIT 1`,
        [`%${table}%`],
      );
      assert(is.defined(session)).true();
      const [terminated] = await controller.client
        .unsafe<{ terminated: boolean }[]>(
        "SELECT pg_terminate_backend($1) AS terminated",
        [session.pid],
      );
      assert(terminated.terminated).true();
      // Let postgres.js publish connection loss before asking the callback to
      // finish; writing COMMIT to its already-closed socket is invalid.
      await sleep(100);

      let failed = false;
      try {
        await tx.commit();
      } catch {
        failed = true;
      }
      assert(failed).true();
      let escaped = false;
      try {
        await Items.insert({ id: 2, value: "escaped" });
        escaped = true;
      } catch {
        // Connection loss makes the scoped executor terminal.
      }
      assert(escaped).false();
      assert(await Observed.count()).equals(0);
      await tx.end();

      await using retry = await first.transaction();
      await Items.insert({ id: 2, value: "retry" });
      await retry.commit();
    } finally {
      await controller.schema.delete(table);
      await Promise.all([first.close(), controller.close()]);
    }
  });

const base_db = new PostgreSQL(config);
baseTest(base_db);
testFork(base_db);
testTransaction(() => ({
  first: new PostgreSQL(config),
  second: new PostgreSQL(config),
}));

const db = new PostgreSQL(config, { debug: true });

function normalize(sql: string) {
  return sql.replace(/\s+/g, " ").trim();
}

testSQL(db, setup => {
  const {
    test: dbTest, $, users, posts, transactions, json, query_equals,
  } = setup;

  dbTest.case("reads JSONB values parsed by the driver", async assert => {
    await $(async () => {
      const value = { jobs: [{ id: 14, status: "running" }] };
      await db.create(json, { id: "jsonb", data: value });

      const [row] = await db.read(json, { where: { id: "jsonb" } });
      assert(row.data).equals(value);
    });
  });

  dbTest.case("stores native JSONB objects", async assert => {
    await $(async () => {
      await db.client.unsafe(`ALTER TABLE "json" ADD CONSTRAINT
        "json_data_object" CHECK (jsonb_typeof("data") = 'object')`);
      const value = { enabled: true };

      await db.create(json, { id: "object", data: value });

      const [stored] = await db.client.unsafe<{
        data: JSONValue;
        type: string;
      }[]>(`SELECT "data", jsonb_typeof("data") AS "type"
        FROM "json" WHERE "id" = 'object'`);
      assert(stored).equals({ data: value, type: "object" });
    });
  });

  dbTest.case("preserves every non-null JSONB shape", async assert => {
    await $(async () => {
      const values: { id: string; data: JSONValue; type: string }[] = [
        { id: "array", data: [1, "two", false], type: "array" },
        { id: "boolean", data: true, type: "boolean" },
        { id: "number", data: 42, type: "number" },
        { id: "object", data: { enabled: true }, type: "object" },
        { id: "string", data: "hello", type: "string" },
        {
          id: "structured-string",
          data: '{"enabled":true}',
          type: "string",
        },
      ];
      for (const { id, data } of values) {
        await db.create(json, { id, data });
      }

      const stored = await db.client.unsafe<{
        id: string;
        data: JSONValue;
        type: string;
      }[]>(`SELECT "id", "data", jsonb_typeof("data") AS "type"
        FROM "json" ORDER BY "id"`);
      const expected = values.toSorted((a, b) => a.id.localeCompare(b.id));
      assert(stored).equals(expected);

      for (const { id, data } of values) {
        const [record] = await db.read(json, { where: { id } });
        assert(record.data).equals(data);
      }
    });
  });

  query_equals("bulk insert uses one multi-row statement", async () => {
    await db.createMany(users, [
      { id: 1, name: "alice", age: 30 },
      { id: 2, name: "bob", age: 25 },
    ]);
  }, `INSERT INTO "users" ("id", "name", "age")
    VALUES ($1, $2, $3), ($4, $5, $6)`);

  dbTest.case("bulk insert rejects the PostgreSQL parameter limit",
    async assert => {
      await $(async () => {
        const records = Array.from({ length: 21_846 }, (_, id) => ({
          id: id + 1,
          name: "user",
          age: 1,
        }));
        let rejected: unknown;
        try {
          await db.createMany(users, records);
        } catch (error) {
          rejected = error;
        }
        assert((rejected as { code?: string }).code)
          .equals(Code.batch_parameters_exceeded);
        assert(await db.read(users, { count: true, where: {} })).equals(0);
      });
    });

  dbTest.case("concurrent bulk inserts return distinct generated keys",
    async assert => {
      await $(async () => {
        const [first, second] = await Promise.all([
          db.createMany<{ id: number; name: string }>(users, [
            { name: "first-a", age: 1 },
            { name: "first-b", age: 2 },
          ]),
          db.createMany<{ id: number; name: string }>(users, [
            { name: "second-a", age: 3 },
            { name: "second-b", age: 4 },
          ]),
        ]);
        const ids = [...first, ...second].map(record => record.id);
        assert(new Set(ids).size).equals(4);
        for (const record of [...first, ...second]) {
          const [stored] = await db.read(users, { where: { id: record.id } });
          assert(stored.name).equals(record.name);
        }
        assert(await db.read(users, { count: true, where: {} })).equals(4);
      });
    });

  query_equals("select all",
    () => db.read(users, { where: {} }),
    "SELECT * FROM \"users\"",
  );

  query_equals("select with fields",
    () => db.read(users, { where: {}, fields: ["name", "age"] }),
    "SELECT \"name\", \"age\" FROM \"users\"",
  );

  query_equals("where equality",
    () => db.read(users, { where: { name: "bob" } }),
    "SELECT * FROM \"users\" WHERE \"name\" = $1",
  );

  query_equals("where multiple fields",
    () => db.read(users, { where: { name: "bob", age: 25 } }),
    "SELECT * FROM \"users\" WHERE \"name\" = $1 AND \"age\" = $2",
  );

  query_equals("where null",
    () => db.read(users, { where: { name: null } }),
    "SELECT * FROM \"users\" WHERE \"name\" IS NULL",
  );

  query_equals("where $ne",
    () => db.read(users, { where: { age: { $ne: 30 } } }),
    "SELECT * FROM \"users\" WHERE \"age\" != $1",
  );

  query_equals("where $gt",
    () => db.read(users, { where: { age: { $gt: 18 } } }),
    "SELECT * FROM \"users\" WHERE \"age\" > $1",
  );

  query_equals("where $gte + $lt",
    () => db.read(users, { where: { age: { $gte: 18, $lt: 65 } } }),
    "SELECT * FROM \"users\" WHERE \"age\" >= $1 AND \"age\" < $2",
  );

  query_equals("sort asc",
    () => db.read(users, { where: {}, sort: { name: "asc" } }),
    "SELECT * FROM \"users\" ORDER BY \"name\" ASC",
  );

  query_equals("sort desc",
    () => db.read(users, { where: {}, sort: { age: "desc" } }),
    "SELECT * FROM \"users\" ORDER BY \"age\" DESC",
  );

  query_equals("limit",
    () => db.read(users, { where: {}, limit: 10 }),
    "SELECT * FROM \"users\" LIMIT 10",
  );

  query_equals("where + sort + limit",
    () => db.read(users, {
      where: { age: { $gt: 21 } },
      sort: { name: "asc" },
      limit: 5,
    }),
    "SELECT * FROM \"users\" WHERE \"age\" > $1 ORDER BY \"name\" ASC LIMIT 5",
  );

  dbTest.case("$like uses LIKE", async assert => {
    await $(async () => {
      await db.read(users, { where: { name: { $like: "bob%" } } });
      const q = db.explain.users.query;
      assert(q.includes(" LIKE ")).true();
      assert(q.includes(" ILIKE ")).false();
    });
  });

  dbTest.case("$ilike uses ILIKE", async assert => {
    await $(async () => {
      await db.read(users, { where: { name: { $ilike: "bob%" } } });
      const q = db.explain.users.query;
      assert(q.includes(" ILIKE ")).true();
    });
  });

  // BIGINT handling, we cast to numeric on compare/order
  dbTest.case("u128 $gt uses ::numeric cast", async assert => {
    await $(async () => {
      await db.read(transactions, { where: { amount: { $gt: 1000n } } });
      assert(db.explain.transactions.query.includes("::numeric")).true();
    });
  });

  dbTest.case("u64 pk $gte uses ::numeric cast", async assert => {
    await $(async () => {
      await db.read(transactions, { where: { id: { $gte: 100n } } });
      assert(db.explain.transactions.query.includes("::numeric")).true();
    });
  });

  // QUERY PLAN
  dbTest.case("plan: name equality uses Seq Scan (no index)", async assert => {
    await $(async () => {
      await db.read(users, { where: { name: "bob" } });
      assert(db.explain.users.plans.some(plan => /Seq Scan/i.test(plan))).true();
    });
  });

  dbTest.case("plan: pk lookup likely uses an index scan", async assert => {
    await $(async () => {
      await db.read(users, { where: { id: 1 } });
      const plans = db.explain.users.plans.join("\n");
      assert(/Index (Only )?Scan|Bitmap Index Scan/i.test(plans)).true();
    });
  });

  dbTest.case("join: simple many-relation", async assert => {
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

      assert(db.explain.users.query.includes("LEFT JOIN")).true();
      assert(db.explain.posts).equals(undefined); // no second query
    });
  });

  dbTest.case("join: field projection", async assert => {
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
      assert(q.includes("LEFT JOIN")).true();
      assert(q.includes("\"title\"")).true();
      assert(q.includes("\"user_id\"")).true();
    });
  });

  dbTest.case("phased: where triggers IN clause", async assert => {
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

      const q = db.explain.posts.query;
      assert(q.includes("IN (")).true();
      assert(q.includes("\"title\" = $1")).true();
    });
  });

  dbTest.case("phased: sort triggers IN clause", async assert => {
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

      const q = db.explain.posts.query;
      assert(q.includes("IN (")).true();
      assert(q.includes("\"title\" DESC")).true();
    });
  });

  dbTest.case("phased: limit triggers window function", async assert => {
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
      assert(q.includes("ROW_NUMBER()")).true();
      assert(q.includes("PARTITION BY")).true();
    });
  });

  dbTest.case("phased: kind=one triggers window function", async assert => {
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

      assert(db.explain.posts.query.includes("ROW_NUMBER()")).true();
    });
  });

  // window function
  dbTest.case("window: ORDER BY uses relation sort", async assert => {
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
      const pattern = /ROW_NUMBER\(\)\s+OVER\s*\(\s*PARTITION\s+BY\s+"user_id"\s+ORDER\s+BY\s+"title"\s+ASC/i;
      assert(pattern.test(q)).true();
    });
  });

  dbTest.case("window: limit + sort returns correct row", async assert => {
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

  dbTest.case("ddl with no input or output", async assert => {
    await $(async () => {
      await db.sql("CREATE INDEX IF NOT EXISTS idx_users_name ON users (name)");
      assert(true).equals(true);
    });
  });

  dbTest.case(
    "raw SQL without input preserves colon-word text",
    async assert => {
      await $(async () => {
        await db.sql(`SELECT '{"key":true}'::jsonb`);
        assert(true).equals(true);
      });
    },
  );

  dbTest.case("raw SQL preserves PostgreSQL quoted literals", async assert => {
    await $(async () => {
      const results = await db.sql({
        query: "SELECT $$:plain$$ AS plain, $tag$:tagged$tag$ AS tagged, "
          + "E'it\\'s :escaped' AS escaped, :value::text AS value",
        params: { value: "bound" },
        output: p.array(p({
          plain: p.string,
          tagged: p.string,
          escaped: p.string,
          value: p.string,
        })),
      });

      assert(results).equals([{
        plain: ":plain",
        tagged: ":tagged",
        escaped: "it's :escaped",
        value: "bound",
      }]);
    });
  });

  dbTest.case("introspects datetime columns", async assert => {
    await db.schema.create("datetime_test", { name: "id", generate: true }, {
      id: "u32",
      created_at: "datetime",
    });

    assert(await db.schema.introspect("datetime_test")).equals({
      id: ["u32", "i64"],
      created_at: ["datetime"],
    });

    await db.schema.delete("datetime_test");
  });
});

// Keep this last: connection loss cannot cancel the suspended callback.
test.case("transaction loss rejects after an advisory lock", async assert => {
  const controller = new PostgreSQL(config);
  const holder = controller.fork({ pool: { max: 1 } });
  const locked = gate();
  let pid = 0;

  try {
    const transaction = holder.client.begin(async sql => {
      const [row] = await sql.unsafe<{ pid: number }[]>(
        "SELECT pg_backend_pid()::int AS pid, "
          + "pg_advisory_xact_lock($1, $2)",
        [100, 100_101],
      );
      pid = row.pid;
      locked.open();
      await new Promise<void>(() => { });
    });
    await locked.opened;

    const [terminated] = await controller.client
      .unsafe<{ terminated: boolean }[]>(
        "SELECT pg_terminate_backend($1) AS terminated",
        [pid],
      );
    assert(terminated.terminated).true();

    const outcome = await Promise.race([
      transaction.then(
        () => ({ rejected: false }),
        error => ({ error, rejected: true }),
      ),
      sleep(2_000).then(() => ({ rejected: false })),
    ]);
    assert(outcome.rejected).true();
    assert("error" in outcome && is.error(outcome.error)).true();

    assert((await controller.client.unsafe("SELECT 1")).length).equals(1);
  } finally {
    await Promise.all([
      controller.close().catch(() => undefined),
      holder.close().catch(() => undefined),
    ]);
  }
});
