import MySQL from "#MySQL";
import type { As } from "@primate/core/db";
import baseTest from "@primate/core/db/test";
import testFork from "@primate/core/db/testFork";
import testSQL from "@primate/core/db/testSQL";
import suite from "@rcompat/test";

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
