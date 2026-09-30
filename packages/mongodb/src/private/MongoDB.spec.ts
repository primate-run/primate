import MongoDB from "#MongoDB";
import baseTest from "@primate/core/db/test";
import testFork from "@primate/core/db/testFork";
import test from "@rcompat/test";

const config = {
  host: "127.0.0.1",
  database: "primate",
  username: "primate",
  password: "primate",
};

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

const db = new MongoDB(config);

baseTest(db);
testFork(db);
