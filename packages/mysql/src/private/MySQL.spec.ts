import MySQL from "#MySQL";
import type { As } from "@primate/core/db";
import baseTest from "@primate/core/db/test";
import testFork from "@primate/core/db/testFork";
import testSQL from "@primate/core/db/testSQL";
import testTransaction from "@primate/core/db/testTransaction";
import store from "@primate/core/store";
import is from "@rcompat/is";
import suite from "@rcompat/test";
import type { PoolConnection } from "mysql2/promise";
import p from "pema";

const config = {
  database: "primate",
  username: "primate",
  password: "primate",
};

type PoolInternals = {
  pool: {
    config: {
      connectionLimit: number;
      maxIdle: number;
      idleTimeout: number;
      connectionConfig: { connectTimeout: number };
    };
  };
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

testTransaction(() => ({
  first: new MySQL(config),
  second: new MySQL(config),
}));

suite.case("sequences lock fresh and existing counters across pools",
  async assert => {
    const first = new MySQL(config);
    const second = new MySQL(config);
    const as: As = {
      table: "independent_sequence",
      pk: null,
      sequences: ["number"],
      types: { number: "u32" },
    };
    try {
      await first.schema.delete(as.table);
      await first.schema.create(as.table, { name: null, generate: false },
        as.types);

      const fresh = await Promise.all([
        first.sequence(as, [{}]),
        second.sequence(as, [{}]),
      ]);
      const fresh_values = new Set(fresh.map(([record]) => record.number));
      assert(fresh_values).equals(new Set([1, 2]));

      const existing = await Promise.all([
        first.sequence(as, [{}]),
        second.sequence(as, [{}]),
      ]);
      const existing_values = new Set(
        existing.map(([record]) => record.number),
      );
      assert(existing_values).equals(new Set([3, 4]));
    } finally {
      await first.schema.delete(as.table);
      await Promise.all([first.close(), second.close()]);
    }
  });

function pool_config(db: MySQL) {
  return (db.client as unknown as PoolInternals).pool.config;
}

suite.case("maps, inherits, and overrides pool controls", async assert => {
  const parent = new MySQL({
    ...config,
    pool: { max: 2, connectTimeout: 2_000, idleTimeout: 3_000 },
  });
  const child = parent.fork({ pool: { max: 1 } });

  try {
    const parent_pool = pool_config(parent);
    const child_pool = pool_config(child);
    assert([
      parent_pool.connectionLimit,
      parent_pool.maxIdle,
      parent_pool.connectionConfig.connectTimeout,
      parent_pool.idleTimeout,
    ]).equals([2, 2, 2_000, 3_000]);
    assert([
      child_pool.connectionLimit,
      child_pool.maxIdle,
      child_pool.connectionConfig.connectTimeout,
      child_pool.idleTimeout,
    ]).equals([1, 1, 2_000, 3_000]);
  } finally {
    await Promise.all([parent.close(), child.close()]);
  }
});

suite.case("rejects invalid constructor and fork controls", async assert => {
  const invalid = [
    { max: 0 },
    { max: 65_536 },
    { connectTimeout: 0 },
    { connectTimeout: 2_147_483_648 },
    { idleTimeout: -1 },
    { idleTimeout: 2_147_483_648 },
  ];

  for (const pool of invalid) {
    assert(() => new MySQL({ ...config, pool })).throws(Error);
  }

  const parent = new MySQL(config);
  try {
    for (const pool of invalid) {
      assert(() => parent.fork({ pool })).throws(Error);
    }
  } finally {
    await parent.close();
  }
});

suite.case("fork pool remains available while parent is full", async assert => {
  const parent = new MySQL({ ...config, pool: { max: 1 } });
  const child = parent.fork();
  const holder = await parent.client.getConnection();
  let released = false;

  try {
    const [parent_rows] = await holder.query("SELECT CONNECTION_ID() AS id");
    const [parent_row] = parent_rows as { id: number }[];
    let parent_completed = false;
    const queued = parent.client.query("SELECT 1").then(() => {
      parent_completed = true;
    });
    await sleep(50);
    assert(parent_completed).false();

    const [child_rows] = await child.client.query(
      "SELECT CONNECTION_ID() AS id",
    );
    const [child_row] = child_rows as { id: number }[];
    assert(child_row.id === parent_row.id).false();

    holder.release();
    released = true;
    await queued;
    assert(parent_completed).true();
  } finally {
    if (!released) holder.release();
    await Promise.all([parent.close(), child.close()]);
  }
});

suite.case("parent and child close independently", async assert => {
  const first_parent = new MySQL(config);
  const first_child = first_parent.fork();
  await Promise.all([
    first_parent.client.query("SELECT 1"),
    first_child.client.query("SELECT 1"),
  ]);
  await first_parent.close();
  const [first_rows] = await first_child.client.query("SELECT 1");
  assert((first_rows as unknown[]).length).equals(1);
  await first_child.close();

  const second_parent = new MySQL(config);
  const second_child = second_parent.fork();
  await Promise.all([
    second_parent.client.query("SELECT 1"),
    second_child.client.query("SELECT 1"),
  ]);
  await second_child.close();
  const [second_rows] = await second_parent.client.query("SELECT 1");
  assert((second_rows as unknown[]).length).equals(1);
  await second_parent.close();
});

const base_db = new MySQL(config);
baseTest(base_db);
testFork(base_db);

const db = new MySQL(config);

const json_as_raw = {
  table: "json",
  pk: "id",
  types: { id: "string", data: "string" } as const,
};

testSQL(db, setup => {
  const { test, $ } = setup;

  test.case("json column rejects invalid json", async assert => {
    await $(async () => {
      try {
        await db.create(json_as_raw, { id: "1", data: "not valid json{{{" });
        assert(false).true();
      } catch {
        assert(true).true();
      }
    });
  });

  test.case("ddl with no input or output", async assert => {
    await $(async () => {
      await db.sql("CREATE INDEX idx_users_name ON users (name(50))");
      assert(true).equals(true);
    });
  });
});

function transaction_stores(table: string, first: MySQL, second: MySQL) {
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

suite.case("failed transaction open releases a pool-of-one connection",
  async assert => {
    const database = new MySQL({ ...config, pool: { max: 1 } });
    const pool = database.client;
    const get_connection = pool.getConnection.bind(pool);
    let failed_connection: PoolConnection | undefined;
    let fail = true;
    pool.getConnection = async () => {
      const connection = await get_connection();
      if (!fail) return connection;
      fail = false;
      failed_connection = connection;
      const begin = connection.beginTransaction.bind(connection);
      connection.beginTransaction = async () => {
        connection.beginTransaction = begin;
        throw new Error("begin failed");
      };
      return connection;
    };

    try {
      let message = "";
      try {
        await database.transaction();
      } catch (error) {
        message = (error as Error).message;
      }
      assert(message).equals("begin failed");

      const opening = database.transaction();
      const outcome = await Promise.race([
        opening.then(transaction => ({ transaction })),
        sleep(500).then(() => ({ transaction: undefined })),
      ]);
      if (is.undefined(outcome.transaction)) failed_connection?.release();
      assert(is.defined(outcome.transaction)).true();
      const transaction = outcome.transaction ?? await opening;
      await transaction.commit();
      await transaction.end();
    } finally {
      await database.close();
    }
  });

suite.case("lock cleanup failure still releases the pinned connection",
  async assert => {
    const table = `tx_cleanup_${crypto.randomUUID().slice(0, 8)}`;
    const database = new MySQL({ ...config, pool: { max: 1 } });
    const observer = new MySQL(config);
    const Items = store({
      table,
      db: database,
      schema: {
        id: store.key.primary(p.u64),
        value: p.string,
      },
    });
    const pool = database.client;
    const get_connection = pool.getConnection.bind(pool);
    let scoped_connection: PoolConnection | undefined;
    pool.getConnection = async () => {
      const connection = await get_connection();
      scoped_connection = connection;
      return connection;
    };

    try {
      await Items.create();
      const transaction = await database.transaction();
      await Items.insert([{ value: "first" }, { value: "second" }]);
      const connection = scoped_connection!;
      const query = connection.query.bind(connection) as
        PoolConnection["query"];
      const cleanup_error = new Error("lock cleanup failed");
      connection.query = ((statement: unknown, ...args: unknown[]) => {
        if (is.string(statement) &&
          statement.startsWith("SELECT RELEASE_LOCK")) {
          connection.query = query;
          return Promise.reject(cleanup_error);
        }
        return Reflect.apply(query, connection, [statement, ...args]);
      }) as PoolConnection["query"];

      let failure: unknown;
      try {
        await transaction.commit();
      } catch (error) {
        failure = error;
      }
      assert(failure).equals(cleanup_error);
      await transaction.end();

      const lock = `primate:${config.database}:${table}:pk`;
      const [rows] = await observer.client.execute(
        "SELECT GET_LOCK(:lock, 0) AS acquired",
        { lock },
      );
      const [row] = rows as { acquired: number }[];
      assert(Number(row.acquired)).equals(1);
      await observer.client.execute(
        "SELECT RELEASE_LOCK(:lock)",
        { lock },
      );

      await using retry = await database.transaction();
      await retry.commit();
    } finally {
      await database.schema.delete(table);
      await Promise.all([database.close(), observer.close()]);
    }
  });

suite.case("failed rollback discards the uncertain pooled session",
  async assert => {
    const table = `tx_rollback_${crypto.randomUUID().slice(0, 8)}`;
    const database = new MySQL({ ...config, pool: { max: 1 } });
    const observer = new MySQL(config);
    const schema = {
      id: store.key.primary(p.string, { generate: false }),
      value: p.string,
    };
    const Items = store({ table, db: database, schema });
    const Observed = store({ table, db: observer, schema });
    const pool = database.client;
    const get_connection = pool.getConnection.bind(pool);
    let scoped_connection: PoolConnection | undefined;
    pool.getConnection = async () => {
      const connection = await get_connection();
      scoped_connection = connection;
      return connection;
    };

    try {
      await Items.create();
      const transaction = await database.transaction();
      await Items.insert({ id: "abandoned", value: "uncommitted" });
      const connection = scoped_connection!;
      const rollback = connection.rollback.bind(connection);
      const rollback_error = new Error("rollback failed");
      connection.rollback = async () => {
        connection.rollback = rollback;
        throw rollback_error;
      };

      let failure: unknown;
      try {
        await transaction.end();
      } catch (error) {
        failure = error;
      }
      assert(failure).equals(rollback_error);

      const borrower = await database.client.getConnection();
      try {
        const [rows] = await borrower.query(
          `SELECT id FROM ${table} WHERE id = 'abandoned'`,
        );
        assert(rows as unknown[]).equals([]);
        await borrower.commit();
      } finally {
        borrower.release();
      }
      assert(await Observed.count()).equals(0);
    } finally {
      await database.schema.delete(table);
      await Promise.all([database.close(), observer.close()]);
    }
  });

suite.case("repeated bigint batches release one scoped advisory lock",
  async assert => {
    for (const completion of ["commit", "rollback"] as const) {
      const table = `tx_repeat_${crypto.randomUUID().slice(0, 8)}`;
      const database = new MySQL({ ...config, pool: { max: 1 } });
      const observer = new MySQL(config);
      const Items = store({
        table,
        db: database,
        schema: {
          id: store.key.primary(p.u64),
          value: p.string,
        },
      });
      try {
        await Items.create();
        const transaction = await database.transaction();
        await Items.insert([{ value: "first" }]);
        await Items.insert([{ value: "second" }]);
        if (completion === "commit") await transaction.commit();
        await transaction.end();

        const lock = `primate:${config.database}:${table}:pk`;
        const [rows] = await observer.client.execute(
          "SELECT GET_LOCK(:lock, 0) AS acquired",
          { lock },
        );
        const [row] = rows as { acquired: number }[];
        assert(Number(row.acquired)).equals(1);
        await observer.client.execute(
          "SELECT RELEASE_LOCK(:lock)",
          { lock },
        );
      } finally {
        await database.schema.delete(table);
        await Promise.all([database.close(), observer.close()]);
      }
    }
  });

suite.case("overlapping bigint batches share one advisory acquisition",
  async assert => {
    const table = `tx_overlap_${crypto.randomUUID().slice(0, 8)}`;
    const database = new MySQL({ ...config, pool: { max: 1 } });
    const observer = new MySQL(config);
    const Items = store({
      table,
      db: database,
      schema: {
        id: store.key.primary(p.u64),
        value: p.string,
      },
    });
    const lock = `primate:${config.database}:${table}:pk`;
    try {
      await Items.create();
      const transaction = await database.transaction();
      const results = await Promise.allSettled([
        Items.insert([{ value: "first" }]),
        Items.insert([{ value: "second" }]),
      ]);
      assert(results.some(result => result.status === "fulfilled")).true();
      await transaction.end();

      const [rows] = await observer.client.execute(
        `SELECT IS_USED_LOCK(:lock) AS owner,
          GET_LOCK(:lock, 0) AS acquired`,
        { lock },
      );
      const [row] = rows as { acquired: number; owner: number | null }[];
      assert(row.owner).equals(null);
      assert(Number(row.acquired)).equals(1);
      await observer.client.execute(
        "SELECT RELEASE_LOCK(:lock)",
        { lock },
      );
    } finally {
      await database.schema.delete(table);
      await Promise.all([database.close(), observer.close()]);
    }
  });

suite.case("scoped writes commit or roll back without early visibility",
  async assert => {
    const table = `tx_${crypto.randomUUID().slice(0, 8)}`;
    const first = new MySQL(config);
    const second = new MySQL(config);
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

suite.case("scoped batches, keys, and sequences reuse one pool connection",
  async assert => {
    const table = `tx_seq_${crypto.randomUUID().slice(0, 8)}`;
    const generated_table = `${table}_key`;
    const bigint_table = `${table}_big`;
    const first = new MySQL({ ...config, pool: { max: 1 } });
    const second = new MySQL(config);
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

      const outside = await First.insert({ id: "c", value: "outside" });
      assert(outside.position).equals(1);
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

suite.case("InnoDB row locks remain held until transaction completion",
  async assert => {
    const table = `tx_lock_${crypto.randomUUID().slice(0, 8)}`;
    const first = new MySQL(config);
    const second = new MySQL(config);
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
