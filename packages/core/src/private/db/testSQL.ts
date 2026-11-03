import type { SQLDB } from "#db/SQLDB";
import test from "@rcompat/test";
import p from "pema";

const dt = {
  u8: p.u8.datatype,
  u32: p.u32.datatype,
  u64: p.u64.datatype,
  u128: p.u128.datatype,
  string: p.string.datatype,
};

const users = {
  table: "users",
  pk: "id",
  types: { id: dt.u32, name: dt.string, age: dt.u8 },
};

const posts = {
  table: "posts",
  pk: "id",
  types: {
    id: dt.u32, user_id: dt.u32, title: dt.string,
  },
};

function _check_sql_types(db: SQLDB) {
  void db.sql({ query: "SELECT ':literal', value::jsonb" });
  void db.sql({
    query: "SELECT $$:plain$$, $tag$:tagged$tag$, E'it\\'s :escaped'",
  });
  void db.sql({
    query: "SELECT $$:plain$$, $tag$:tagged$tag$, :value",
    params: { value: 1 },
  });
  // @ts-expect-error a parameterized query requires parameters
  void db.sql({ query: "SELECT :age" });
  void db.sql({
    query: "SELECT :age",
    // @ts-expect-error parameters cannot contain unrelated keys
    params: { age: 18, name: "alice" },
  });
}

const transactions = {
  table: "transactions",
  pk: "id",
  types: {
    id: dt.u64, amount: dt.u128, memo: dt.string,
  },
};

const json = {
  table: "json",
  pk: "id",
  types: { id: dt.string, data: "json" } as const,
};

const pk_config = { name: "id", generate: true };

type Setup = {
  $: (body: () => Promise<void>) => Promise<void>;
  users: typeof users;
  posts: typeof posts;
  transactions: typeof transactions;
  json: typeof json;
  test: typeof test;
  query_equals: (name: string, work: Work, expected: string) => void;
};

type Work = () => Promise<unknown>;

function normalize(sql: string) {
  return sql.replace(/\s+/g, " ").trim();
}

export default function testSQL(db: SQLDB, cb: (setup: Setup) => void) {
  async function $(body: () => Promise<void>) {
    await db.schema.create("users", pk_config, users.types);
    await db.schema.create("posts", pk_config, posts.types);
    await db.schema.create("transactions", pk_config, transactions.types);
    await db.schema.create("json", pk_config, json.types);
    await body();
    await db.schema.delete("users");
    await db.schema.delete("posts");
    await db.schema.delete("transactions");
    await db.schema.delete("json");
  }

  function query_equals(name: string, work: Work, expected: string) {
    test.case(name, async assert => {
      await $(async () => {
        await work();
        assert(normalize((db as any).explain.users.query))
          .equals(normalize(expected));
      });
    });
  }

  cb({
    $,
    users,
    posts,
    transactions,
    json,
    test,
    query_equals,
  });

  test.ended(() => db.close());

  test.group("sql", () => {
    test.case("select with parameters and output", async assert => {
      await $(async () => {
        await db.create(users, { id: 1, name: "alice", age: 30 });
        await db.create(users, { id: 2, name: "bob", age: 25 });

        const results = await db.sql({
          params: { age: 24 },
          query: "SELECT name FROM users WHERE age > :age",
          output: p.array(p({ name: p.string })),
        });

        assert(results.length).equals(2);
        assert(results[0].name).equals("alice");
        assert(results[1].name).equals("bob");
      });
    });

    test.case("select with no input", async assert => {
      await $(async () => {
        await db.create(users, { id: 1, name: "alice", age: 30 });
        await db.create(users, { id: 2, name: "bob", age: 25 });

        const results = await db.sql({
          query: "SELECT name FROM users",
          output: p.array(p({ name: p.string })),
        });

        assert(results.length).equals(2);
      });
    });

    test.case("raw SQL preserves colon-word literals", async assert => {
      await $(async () => {
        await db.create(users, { id: 1, name: "alice", age: 30 });

        const results = await db.sql({
          query: "SELECT ':true' AS name FROM users",
          output: p.array(p({ name: p.string })),
        });

        assert(results).equals([{ name: ":true" }]);
      });
    });

    test.case("insert with parameters and no output", async assert => {
      await $(async () => {
        await db.sql({
          params: { name: "charlie", age: 20 },
          query: "INSERT INTO users (name, age) VALUES (:name, :age)",
        });

        const rows = await db.read(users, { where: { name: "charlie" } });
        assert(rows.length).equals(1);
        assert(rows[0].name).equals("charlie");
      });
    });

    test.case("update with no output", async assert => {
      await $(async () => {
        await db.create(users, { id: 1, name: "alice", age: 30 });

        await db.sql({
          params: { age: 31, name: "alice" },
          query: "UPDATE users SET age = :age WHERE name = :name",
        });

        const rows = await db.read(users, { where: { name: "alice" } });
        assert(rows[0].age).equals(31);
      });
    });

    test.case("delete with no output", async assert => {
      await $(async () => {
        await db.create(users, { id: 1, name: "alice", age: 30 });

        await db.sql({
          params: { name: "alice" },
          query: "DELETE FROM users WHERE name = :name",
        });

        const rows = await db.read(users, { where: {} });
        assert(rows.length).equals(0);
      });
    });

    test.case("repeated parameters", async assert => {
      await $(async () => {
        await db.create(users, { id: 1, name: "alice", age: 30 });
        const results = await db.sql({
          params: { age: 30 },
          query: "SELECT name FROM users WHERE age = :age OR age = :age",
          output: p.array(p({ name: p.string })),
        });
        assert(results).equals([{ name: "alice" }]);
      });
    });

    test.case("empty result", async assert => {
      await $(async () => {
        const results = await db.sql({
          params: { age: 100 },
          query: "SELECT name FROM users WHERE age > :age",
          output: p.array(p({ name: p.string })),
        });

        assert(results.length).equals(0);
      });
    });

    test.case("static SQL executes immediately", async assert => {
      await $(async () => {
        const result = await db.sql(
          "CREATE INDEX idx_users_age ON users (age)",
        );
        assert(result).equals(undefined);
      });
    });

    test.case("output validation fails", async assert => {
      await $(async () => {
        await db.create(users, { id: 1, name: "alice", age: 30 });

        try {
          await db.sql({
            query: "SELECT name FROM users",
            output: p.array(p({ name: p.u8 })),
          });
          assert(false).true();
        } catch {
          assert(true).true();
        }
      });
    });
  });
}
