import MongoDB from "#MongoDB";
import type { As } from "@primate/core/db";
import baseTest from "@primate/core/db/test";
import testFork from "@primate/core/db/testFork";
import is from "@rcompat/is";
import test from "@rcompat/test";
import type { Dict } from "@rcompat/type";

const config = {
  host: "127.0.0.1",
  database: "primate",
  username: "primate",
  password: "primate",
};

test.case("explicitly rejects transactions", async assert => {
  const db = new MongoDB(config);
  try {
    await db.transaction();
    assert(false).true();
  } catch (error) {
    assert((error as Error).message).includes("MongoDB does not support");
  }
});

test.case("maps, inherits, and overrides pool controls", async assert => {
  const parent = new MongoDB({
    ...config,
    pool: { max: 2, connectTimeout: 2_000, idleTimeout: 3_000 },
  });
  const child = parent.fork({ pool: { max: 1 } });

  try {
    await Promise.all([
      parent.schema.introspect("pool_mapping_probe"),
      child.schema.introspect("pool_mapping_probe"),
    ]);
    assert([
      parent.client.options.maxPoolSize,
      parent.client.options.connectTimeoutMS,
      parent.client.options.maxIdleTimeMS,
    ]).equals([2, 2_000, 3_000]);
    assert([
      child.client.options.maxPoolSize,
      child.client.options.connectTimeoutMS,
      child.client.options.maxIdleTimeMS,
    ]).equals([1, 2_000, 3_000]);
  } finally {
    await Promise.all([parent.close(), child.close()]);
  }
});

test.case("rejects invalid constructor and fork controls", async assert => {
  const invalid = [
    { max: 0 },
    { max: 65_536 },
    { connectTimeout: 0 },
    { connectTimeout: 2_147_483_648 },
    { idleTimeout: -1 },
    { idleTimeout: 2_147_483_648 },
  ];

  for (const pool of invalid) {
    assert(() => new MongoDB({ ...config, pool })).throws(Error);
  }

  const parent = new MongoDB(config);
  try {
    for (const pool of invalid) {
      assert(() => parent.fork({ pool })).throws(Error);
    }
  } finally {
    await parent.close();
  }
});

test.case("fork owns capacity independent from parent", async assert => {
  const parent = new MongoDB({ ...config, pool: { max: 1 } });
  const child = parent.fork();
  const collection_name = "pool_contention_probe";

  try {
    await parent.schema.delete(collection_name);
    await parent.schema.create(collection_name, {
      name: "id",
      generate: false,
    }, { id: "string" });
    await parent.client.db(config.database).collection(collection_name)
      .insertOne({ value: 1 });
    await child.schema.introspect(collection_name);

    let active = 0;
    let maximum = 0;
    const checked_out = () => {
      active += 1;
      maximum = Math.max(maximum, active);
    };
    const checked_in = () => { active -= 1; };
    parent.client.on("connectionCheckedOut", checked_out);
    parent.client.on("connectionCheckedIn", checked_in);
    child.client.on("connectionCheckedOut", checked_out);
    child.client.on("connectionCheckedIn", checked_in);

    const parent_collection = parent.client.db(config.database)
      .collection(collection_name);
    const child_collection = child.client.db(config.database)
      .collection(collection_name);
    const delayed = { $where: "sleep(150); return true" };

    await Promise.all([
      parent_collection.findOne(delayed),
      parent_collection.findOne(delayed),
    ]);
    assert(maximum).equals(1);

    active = 0;
    maximum = 0;
    await Promise.all([
      parent_collection.findOne(delayed),
      child_collection.findOne(delayed),
    ]);
    assert(maximum).equals(2);
  } finally {
    await parent.schema.delete(collection_name);
    await Promise.all([parent.close(), child.close()]);
  }
});

test.case("parent and child close independently", async assert => {
  const first_parent = new MongoDB(config);
  const first_child = first_parent.fork();
  await Promise.all([
    first_parent.schema.introspect("pool_close_probe"),
    first_child.schema.introspect("pool_close_probe"),
  ]);
  await first_parent.close();
  const first_ping = await first_child.client.db(config.database)
    .command({ ping: 1 });
  assert(first_ping.ok).equals(1);
  await first_child.close();

  const second_parent = new MongoDB(config);
  const second_child = second_parent.fork();
  await Promise.all([
    second_parent.schema.introspect("pool_close_probe"),
    second_child.schema.introspect("pool_close_probe"),
  ]);
  await second_child.close();
  const second_ping = await second_parent.client.db(config.database)
    .command({ ping: 1 });
  assert(second_ping.ok).equals(1);
  await second_parent.close();
});

type Failure = "before-first" | "after-prefix" | "after-all";

class FailingConversionMongoDB extends MongoDB {
  #failed = false;
  #failure: Failure;
  #restored = 0;
  #table: string;

  constructor(failure: Failure, table: string) {
    super(config);
    this.#failure = failure;
    this.#table = table;
  }

  override async create<O extends Dict>(as: As, record: Dict): Promise<O> {
    const restoring = as.table === this.#table && is.string(record.id);
    if (
      restoring && !this.#failed && (
        this.#failure === "before-first" && this.#restored === 0 ||
        this.#failure === "after-prefix" && this.#restored === 1
      )
    ) {
      this.#failed = true;
      throw new Error(`forced ${this.#failure} conversion failure`);
    }
    const created = await super.create<O>(as, record);
    if (restoring) this.#restored++;
    if (
      restoring && this.#failure === "after-all" && !this.#failed &&
      this.#restored === 2
    ) {
      this.#failed = true;
      throw new Error("forced after-all conversion failure");
    }
    return created;
  }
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

function migration_plan(): UpgradePlan {
  return {
    version: 1,
    entries: [1, 2].map((legacy, index) => ({
      file: `${legacy}-migration.ts`,
      legacy,
      id: `0000000${legacy}`,
      parents: index === 0 ? [] : [`0000000${legacy - 1}`],
    })),
  };
}

for (const failure of [
  "before-first",
  "after-prefix",
  "after-all",
] as const) {
  test.case(`recovers conversion ${failure} restored insert`, async assert => {
    const table = `upgrade_${failure.replaceAll("-", "_")}_${
      crypto.randomUUID().slice(0, 8)}`;
    const timestamps = [
      new Date("2026-01-01T00:00:00.000Z"),
      new Date("2026-01-02T00:00:00.000Z"),
    ];
    const plan = migration_plan();
    const seed = new MongoDB(config);
    try {
      const legacy = migration_as(table, true);
      await seed.schema.create(table, { name: "id", generate: false },
        legacy.types);
      for (let index = 0; index < timestamps.length; index++) {
        await seed.create(legacy, {
          id: index + 1,
          applied: timestamps[index],
        });
      }
    } finally {
      await seed.close();
    }

    try {
      let message = "";
      try {
        await baseTest.migration.upgrade(
          new FailingConversionMongoDB(failure, table),
          table,
          plan,
        );
      } catch (error) {
        message = (error as Error).message;
      }
      assert(message).includes(`forced ${failure} conversion failure`);

      await baseTest.migration.upgrade(new MongoDB(config), table, plan);

      let runs = 0;
      await baseTest.migration.apply(
        new MongoDB(config),
        table,
        plan.entries.map(entry => ({
          ...entry,
          name: entry.file,
          run() {
            runs++;
          },
        })),
      );
      assert(runs).equals(0);

      const reopened = new MongoDB(config);
      const rows = await reopened.read(migration_as(table, false), {
        where: {},
        sort: { id: "asc" },
      });
      assert(rows.map(row => row.id)).equals(["00000001", "00000002"]);
      assert(rows.map(row => is.date(row.applied)
        ? row.applied.toISOString()
        : "invalid")).equals(timestamps.map(date => date.toISOString()));
      const marker = await reopened.client.db(config.database)
        .collection<{ _id: string }>(`${table}__primate_lock`)
        .findOne({ _id: "upgrade" });
      assert(marker).equals(null);
      await reopened.close();
    } finally {
      const cleanup = new MongoDB(config);
      await cleanup.schema.delete(table);
      await cleanup.schema.delete(`${table}__primate_lock`);
      await cleanup.close();
    }
  });
}

for (const initial of ["empty", "absent"] as const) {
  test.case(`converts an ${initial} MongoDB ledger without stale rows`,
    async assert => {
      const table = `upgrade_${initial}_${crypto.randomUUID().slice(0, 8)}`;
      const plan = migration_plan();
      plan.ledger = [{
        legacy: 1,
        id: "00000001",
        applied: "2020-01-01T00:00:00.000Z",
      }];
      plan.recovery = {
        table: "unrelated_target",
        token: crypto.randomUUID(),
      };
      plan.completed = true;
      const converting = new MongoDB(config);
      if (initial === "empty") {
        await converting.schema.create(
          table,
          { name: "id", generate: false },
          migration_as(table, true).types,
        );
      }
      try {
        await baseTest.migration.upgrade(converting, table, plan);
        const reopened = new MongoDB(config);
        const rows = await reopened.read(migration_as(table, false), {
          where: {},
        });
        assert(rows).equals([]);
        assert(plan.ledger).equals([]);
        await reopened.close();
      } finally {
        const cleanup = new MongoDB(config);
        await cleanup.schema.delete(table);
        await cleanup.schema.delete(`${table}__primate_lock`);
        await cleanup.close();
      }
    });
}

const db = new MongoDB(config);

baseTest(db);
testFork(db);
