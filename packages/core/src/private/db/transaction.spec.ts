import type As from "#db/As";
import type { TransactionExecutor } from "#db/DB";
import db_errors from "#db/errors";
import MemoryDB from "#db/MemoryDB";
import transaction from "#db/transaction";
import store from "#store";
import key from "#store/key";
import errors from "@rcompat/error";
import is from "@rcompat/is";
import test from "@rcompat/test";
import p from "pema";

const Code = db_errors.Code;
const operations = new Set([
  "create",
  "createMany",
  "delete",
  "read",
  "sequence",
  "update",
]);

class TransactionDB extends MemoryDB {
  override readonly capabilities = undefined;
  events: string[] = [];
  fail_open = false;
  fail_commit = false;
  lock_found = true;
  rollback_wait?: Promise<void>;

  override transaction() {
    return transaction.start(this, () => {
      this.events.push("open");
      if (this.fail_open) {
        this.fail_open = false;
        return Promise.resolve().then(() => {
          throw new Error("driver open failed");
        });
      }
      const executor = new Proxy(this, {
        get: (target, property) => {
          if (property === "lock") {
            return (as: As,
              args: Parameters<TransactionExecutor["lock"]>[1]) => {
              this.events.push("lock");
              return this.lock_found ? target.read(as, args) : [];
            };
          }
          const value = Reflect.get(target, property, target);
          if (is.string(property) && operations.has(property)) {
            return (...args: unknown[]) => {
              this.events.push(property);
              return (value as (...args: unknown[]) => unknown)
                .apply(target, args);
            };
          }
          return is.function(value)
            ? (value as (...args: unknown[]) => unknown).bind(target)
            : value;
        },
      }) as unknown as TransactionExecutor;

      return {
        executor,
        commit: () => {
          this.events.push("commit");
          if (this.fail_commit) throw new Error("driver commit failed");
        },
        rollback: async () => {
          await this.rollback_wait;
          this.events.push("rollback");
        },
      };
    });
  }
}

function fixture<D extends MemoryDB>(db: D) {
  const Item = store({
    table: "item",
    db,
    schema: {
      id: key.primary(p.string, { generate: false }),
      position: p.u32.sequence(),
      value: p.string,
    },
  });
  return { db, Item };
}

function transaction_fixture() {
  return fixture(new TransactionDB());
}

async function code(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (errors.CodeError.is(error)) return error.code;
    throw error;
  }
}

test.case("MemoryDB explicitly rejects transactions", async assert => {
  const db = new MemoryDB();
  assert(await code(() => db.transaction()))
    .equals(Code.transaction_unsupported);
});

test.case("Store lock requires a supported live transaction", async assert => {
  const unsupported = fixture(new MemoryDB());
  await unsupported.Item.create();
  assert(await code(() => unsupported.Item.lock("missing")))
    .equals(Code.transaction_unsupported);

  const { Item } = transaction_fixture();
  await Item.create();
  assert(await code(() => Item.lock("missing")))
    .equals(Code.transaction_required);
});

test.case("Store operations use the scoped executor", async assert => {
  const { db, Item } = transaction_fixture();
  await Item.create();

  await using tx = await db.transaction();
  await Item.insert([
    { id: "one", value: "first" },
    { id: "two", value: "second" },
  ]);
  const locked = await Item.lock("one", { select: ["value"] });
  assert(locked).equals({ value: "first" });
  await Item.get("one");
  await Item.update("one", { set: { value: "updated" } });
  await Item.delete("two");
  await tx.commit();

  assert(db.events).equals([
    "open",
    "sequence",
    "createMany",
    "lock",
    "read",
    "update",
    "delete",
    "commit",
  ]);
});

test.case("Store lock reports a missing primary-key row", async assert => {
  const { db, Item } = transaction_fixture();
  await Item.create();
  db.lock_found = false;

  await using _tx = await db.transaction();
  assert(await code(() => Item.lock("missing")))
    .equals(Code.record_not_found);
});

test.case("uncommitted disposal awaits rollback", async assert => {
  const { db } = transaction_fixture();
  let release = () => {};
  db.rollback_wait = new Promise<void>(resolve => {
    release = resolve;
  });
  let disposed = false;

  const work = (async () => {
    await using _tx = await db.transaction();
  })().then(() => {
    disposed = true;
  });

  await Promise.resolve();
  assert(disposed).false();
  release();
  await work;
  assert(disposed).true();
  assert(db.events).equals(["open", "rollback"]);
});

test.case("committed disposal does not roll back", async assert => {
  const { db } = transaction_fixture();
  {
    await using tx = await db.transaction();
    await tx.commit();
  }
  assert(db.events).equals(["open", "commit"]);
});

test.case("transaction observers track commit, rollback, and failed commit",
  async assert => {
    const { db } = transaction_fixture();
    const outcomes: string[] = [];
    assert(transaction.observe(db, outcome => outcomes.push(outcome))).false();

    {
      await using tx = await db.transaction();
      assert(transaction.observe(db, outcome => outcomes.push(outcome))).true();
      await tx.commit();
    }
    assert(outcomes).equals(["committed"]);

    {
      await using _tx = await db.transaction();
      transaction.observe(db, outcome => outcomes.push(outcome));
    }
    assert(outcomes).equals(["committed", "rolled_back"]);

    db.fail_commit = true;
    {
      await using tx = await db.transaction();
      transaction.observe(db, outcome => outcomes.push(outcome));
      try {
        await tx.commit();
      } catch (error) {
        assert((error as Error).message).equals("driver commit failed");
      }
      assert(outcomes).equals(["committed", "rolled_back"]);
    }
    assert(outcomes).equals(["committed", "rolled_back", "rolled_back"]);
  });

test.case("end rolls back once and permits a later scope", async assert => {
  const { db } = transaction_fixture();
  {
    await using first = await db.transaction();
    await first.end();
    await first.end();

    await using second = await db.transaction();
    await second.commit();
  }
  assert(db.events).equals(["open", "rollback", "open", "commit"]);
});

test.case("commit requires end before later Store work", async assert => {
  const { db, Item } = transaction_fixture();
  await Item.create();
  await Item.insert({ id: "outside", value: "stored" });

  await using tx = await db.transaction();
  await tx.commit();
  assert(await code(() => Item.count())).equals(Code.transaction_stale);
  await tx.end();
  assert(await Item.count()).equals(1);
});

test.case("same-database nested transactions are rejected", async assert => {
  const { db } = transaction_fixture();
  await using _tx = await db.transaction();
  assert(await code(() => db.transaction())).equals(Code.transaction_nested);
});

test.case("different databases have independent simultaneous scopes",
  async assert => {
    const first = transaction_fixture();
    const second = transaction_fixture();
    await first.Item.create();
    await second.Item.create();

    await using first_tx = await first.db.transaction();
    await using second_tx = await second.db.transaction();
    await first.Item.insert({ id: "first", value: "one" });
    await second.Item.insert({ id: "second", value: "two" });
    await first_tx.commit();
    await second_tx.commit();

    assert(first.db.events.includes("create")).true();
    assert(second.db.events.includes("create")).true();
  });

test.case("ending either database scope preserves the other executor",
  async assert => {
    for (const end_first of ["first", "second"] as const) {
      const first = transaction_fixture();
      const second = transaction_fixture();
      await first.Item.create();
      await second.Item.create();
      const first_tx = await first.db.transaction();
      const second_tx = await second.db.transaction();
      first.db.events = [];
      second.db.events = [];

      if (end_first === "first") {
        await first_tx.end();
        await second.Item.count();
        assert(second.db.events).equals(["read"]);
      } else {
        await second_tx.end();
        await first.Item.count();
        assert(first.db.events).equals(["read"]);
      }

      await first_tx.end();
      await second_tx.end();
    }
  });

test.case("early end and disposal preserve another database scope",
  async assert => {
    const first = transaction_fixture();
    const second = transaction_fixture();
    await first.Item.create();
    await second.Item.create();

    {
      await using first_tx = await first.db.transaction();
      await using _second_tx = await second.db.transaction();
      second.db.events = [];
      await first_tx.end();
      await second.Item.count();
      assert(second.db.events).equals(["read"]);
    }
    assert(first.db.events.filter(event => event === "rollback").length)
      .equals(1);
  });

test.case("failed open recovery preserves another database scope",
  async assert => {
    const failing = transaction_fixture();
    const active = transaction_fixture();
    await failing.Item.create();
    await active.Item.create();
    await using _active_tx = await active.db.transaction();
    active.db.events = [];
    failing.db.fail_open = true;

    try {
      await failing.db.transaction();
    } catch {
      // Expected driver-open failure.
    }
    await active.Item.count();
    assert(active.db.events).equals(["read"]);
    await failing.Item.insert({ id: "outside", value: "stored" });
    assert(await failing.Item.count()).equals(1);
  });

test.case("detached work cannot use a disposed scope", async assert => {
  const { db, Item } = transaction_fixture();
  await Item.create();
  let release = () => {};
  const wait = new Promise<void>(resolve => {
    release = resolve;
  });
  let detached: Promise<unknown>;

  {
    await using _tx = await db.transaction();
    detached = (async () => {
      await wait;
      return await code(() => Item.count());
    })();
  }

  release();
  assert(await detached!).equals(Code.transaction_stale);
});

test.case("an async open failure restores ordinary behavior and retry",
  async assert => {
    const { db, Item } = transaction_fixture();
    await Item.create();
    db.fail_open = true;

    let message = "";
    try {
      await db.transaction();
    } catch (error) {
      message = (error as Error).message;
    }
    assert(message).equals("driver open failed");

    await Item.insert({ id: "outside", value: "stored" });
    assert(await Item.count()).equals(1);

    await using tx = await db.transaction();
    await tx.commit();
    assert(db.events).equals(["open", "open", "commit"]);
  });

test.case("a later scope replaces a disposed scope", async assert => {
  const { db } = transaction_fixture();
  {
    await using _first = await db.transaction();
  }
  {
    await using second = await db.transaction();
    await second.commit();
  }
  assert(db.events).equals(["open", "rollback", "open", "commit"]);
});
