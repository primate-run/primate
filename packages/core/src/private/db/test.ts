import type AppFacade from "#app/Facade";
import type DB from "#db/DB";
import db_errors from "#db/errors";
import type { Code } from "#db/errors";
import production from "#db/migration/production";
import type { MigrationEntry } from "#db/migration/production";
import migration_store from "#db/migration/store";
import migration_upgrade from "#db/migration/upgrade";
import type { UpgradePlan } from "#db/migration/upgrade";
import store from "#store";
import key from "#store/key";
import relation from "#store/relation";
import type Store from "#store/Store";
import errors from "@rcompat/error";
import type { Asserter } from "@rcompat/test";
import test from "@rcompat/test";
import type { Dict, MaybePromise } from "@rcompat/type";
import p from "pema";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";

const Code = db_errors.Code;

type Body = (assert: Asserter) => Promise<void>;

const BAD_WHERE: {
  label: string;
  base: Dict;
  with: Dict;
  expected: Code;
}[] = [
    {
      label: "reject array where value",
      base: { name: ["Donald"] },
      with: { title: ["foo a"] },
      expected: Code.where_invalid_value,
    },
    {
      label: "reject empty operator object",
      base: { name: {} },
      with: { title: {} },
      expected: Code.operator_empty,
    },
    {
      label: "reject undefined where value",
      base: { age: undefined },
      with: { title: undefined },
      expected: Code.field_undefined,
    },
    {
      label: "reject unknown operator",
      base: { name: { $nope: "x" } },
      with: { title: { $nope: "x" } },
      expected: Code.operator_unknown,
    },
  ];

const BAD_SELECT: {
  label: string;
  base: unknown[];
  with: unknown[];
  expected: Code;
}[] = [
    {
      label: "reject empty select",
      base: [],
      with: [],
      expected: Code.select_empty,
    },
    {
      label: "reject unknown select column",
      base: ["nope"],
      with: ["nope"],
      expected: Code.field_unknown,
    },
    {
      label: "reject duplicate select fields",
      base: ["id", "id"],
      with: ["id", "id"],
      expected: Code.field_duplicate,
    },
  ];

const BAD_SORT: {
  label: string;
  base: Dict;
  with: Dict;
  expected: Code;
}[] = [
    {
      label: "reject empty sort",
      base: {},
      with: {},
      expected: Code.sort_empty,
    },
    {
      label: "reject unknown sort column",
      base: { nope: "asc" },
      with: { nope: "asc" },
      expected: Code.field_unknown,
    },
    {
      label: "reject invalid direction",
      base: { age: "ascending" },
      with: { title: "ascending" },
      expected: Code.sort_invalid_value,
    },
    {
      label: "reject undefined direction",
      base: { age: undefined },
      with: { title: undefined },
      expected: Code.sort_invalid_value,
    },
  ];

const BAD_WHERE_COLUMN: {
  label: string;
  base: Dict;
  with: Dict;
  expected: Code;
}[] = [
    {
      label: "reject unknown criteria column",
      base: { nope: "x" },
      with: { nope: "x" },
      expected: Code.field_unknown,
    },
  ];

const USERS = {
  ben: { age: 60, lastname: "Miller", name: "Ben" },
  donald: { age: 30, lastname: "Duck", name: "Donald" },
  jeremy: { age: 20, name: "Just Jeremy" },
  paul: { age: 40, lastname: "Miller", name: "Paul" },
  ryan: { age: 40, lastname: "Wilson", name: "Ryan" },
};
type User = keyof typeof USERS;

function pick<
  D extends Dict,
  P extends (keyof D)[],
>(record: D, ...projection: P): Pick<D, P[number]> {
  return Object.fromEntries(
    Object.entries(record).filter(([k]) => projection.includes(k as keyof D)),
  ) as Pick<D, P[number]>;
}

async function throws(
  assert: Asserter,
  code: Code,
  fn: () => MaybePromise<any>,
) {
  try {
    await fn();
    assert(false).true();
  } catch (error) {
    if (errors.CodeError.is(error)) {
      assert(error.code).equals(code);
    }
  }
}

function setup<D extends DB>(db: D) {
  test.ended(() => db.close());

  const Post = store({
    table: "post",
    db,
    schema: {
      id: key.primary(p.uuid),
      title: p.string,
      user_id: p.uint,
    },
  });

  Post.update;

  test.case("#table typed from table name", assert => {
    assert(Post.table).type<"post">();
  });

  const User = store({
    table: "user",
    db,
    schema: {
      id: key.primary(p.uuid),
      age: p.u8.optional(),
      lastname: p.string.optional(),
      name: p.string.default("Donald"),
    },
  });

  const Sequence = store({
    table: "sequence_event",
    db,
    schema: {
      id: key.primary(p.string, { generate: false }),
      number: p.u32.sequence(),
    },
  });

  test.case("sequence insert is optional but stored output is required",
    assert => {
      const input: typeof Sequence.Insert = { id: "typed" };
      assert(input).type<{ id: string; number?: number | undefined }>();
      assert<typeof Sequence.infer.number>().type<number>();
    });

  if (is.defined(db.sequence)) {
    $store("sequence: starts at one and increases", Sequence, async assert => {
      const first = await Sequence.insert({ id: "first" });
      const second = await Sequence.insert({ id: "second" });
      assert([first.number, second.number]).equals([1, 2]);
    });

    $store("sequence: deletion never reuses values", Sequence, async assert => {
      await Sequence.insert({ id: "first" });
      const second = await Sequence.insert({ id: "second" });
      await Sequence.delete("second");
      const third = await Sequence.insert({ id: "third" });
      assert([second.number, third.number]).equals([2, 3]);
    });

    $store("sequence: batches allocate in input order", Sequence,
      async assert => {
        const rows = await Sequence.insert([
          { id: "first" }, { id: "second" }, { id: "third" },
        ]);
        assert(rows.map(row => row.number)).equals([1, 2, 3]);
      });

    $store("sequence: concurrent inserts are distinct", Sequence,
      async assert => {
        const rows = await Promise.all(Array.from({ length: 12 }, (_, index) =>
          Sequence.insert({ id: `row-${index}` })));
        assert(new Set(rows.map(row => row.number)).size).equals(rows.length);
      });

    $store("sequence: concurrent batches reserve disjoint ranges", Sequence,
      async assert => {
        const [first, second] = await Promise.all([
          Sequence.insert([{ id: "a" }, { id: "b" }, { id: "c" }]),
          Sequence.insert([{ id: "d" }, { id: "e" }, { id: "f" }]),
        ]);
        const values = [...first, ...second].map(row => row.number);
        assert(new Set(values).size).equals(6);
        assert(first[2].number - first[0].number).equals(2);
        assert(second[2].number - second[0].number).equals(2);
      });

    $store("sequence: explicit values advance but never rewind", Sequence,
      async assert => {
        await Sequence.insert({ id: "high", number: 100 });
        const after_high = await Sequence.insert({ id: "generated" });
        await Sequence.insert({ id: "low", number: 3 });
        const after_low = await Sequence.insert({ id: "next" });
        assert([after_high.number, after_low.number]).equals([101, 102]);
      });

    $store("sequence: concurrent advancement cannot race backwards", Sequence,
      async assert => {
        const [explicit, generated] = await Promise.all([
          Sequence.insert({ id: "explicit", number: 100 }),
          Sequence.insert({ id: "generated" }),
        ]);
        const next = await Sequence.insert({ id: "next" });
        assert(explicit.number).equals(100);
        assert(generated.number === 1 || generated.number === 101).true();
        assert(next.number > 100).true();
      });

    $store("sequence: failed inserts leave gaps without reuse", Sequence,
      async assert => {
        await Sequence.insert({ id: "duplicate" });
        await throws(assert, Code.pk_duplicate,
          () => Sequence.insert({ id: "duplicate" }));
        const next = await Sequence.insert({ id: "next" });
        assert(next.number).equals(3);
      });

    test.case("sequence: existing rows initialize the high-water mark",
      async assert => {
        const Legacy = store({
          table: "sequence_existing",
          db,
          schema: {
            id: key.primary(p.string, { generate: false }),
            number: p.u32,
          },
        });
        const Current = store({
          table: "sequence_existing",
          db,
          schema: {
            id: key.primary(p.string, { generate: false }),
            number: p.u32.sequence(),
          },
        });
        await Legacy.create();
        try {
          await Legacy.insert({ id: "legacy", number: 40 });
          const generated = await Current.insert({ id: "current" });
          assert(generated.number).equals(41);
        } finally {
          await Legacy.drop();
        }
      });

    test.case("sequence: field rename preserves the counter", async assert => {
      const Before = store({
        table: "sequence_rename",
        db,
        schema: {
          id: key.primary(p.string, { generate: false }),
          number: p.u32.sequence(),
        },
      });
      const After = store({
        table: "sequence_rename",
        db,
        schema: {
          id: key.primary(p.string, { generate: false }),
          position: p.u32.sequence(),
        },
      });
      await Before.create();
      try {
        await Before.insert({ id: "before" });
        await db.schema.alter("sequence_rename", {
          add: {}, drop: [], rename: [["number", "position"]],
        });
        const generated = await After.insert({ id: "after" });
        assert(generated.position).equals(2);
      } finally {
        await After.drop();
      }
    });

    test.case("sequence: table deletion clears its counter", async assert => {
      await Sequence.create();
      await Sequence.insert({ id: "before" });
      await Sequence.drop();
      await Sequence.create();
      try {
        const generated = await Sequence.insert({ id: "after" });
        assert(generated.number).equals(1);
      } finally {
        await Sequence.drop();
      }
    });

    test.case("sequence: table deletion only clears its own counter",
      async assert => {
        const Keeper = store({
          table: "sequenceza",
          db,
          schema: {
            id: key.primary(p.string, { generate: false }),
            number: p.u32.sequence(),
          },
        });
        const Unrelated = store({
          table: "sequence_a",
          db,
          schema: {
            id: key.primary(p.string, { generate: false }),
            number: p.u32.sequence(),
          },
        });
        await Keeper.create();
        await Unrelated.create();
        try {
          await Keeper.insert({ id: "first" });
          await Keeper.insert({ id: "second" });
          await Keeper.delete("second");
          await Unrelated.drop();
          const third = await Keeper.insert({ id: "third" });
          assert(third.number).equals(3);
        } finally {
          await Keeper.drop();
          await Unrelated.drop();
        }
      });

    test.case("sequence: every unsigned width rejects overflow",
      async assert => {
        const cases = [
          ["u8", p.u8.sequence(), 255],
          ["u16", p.u16.sequence(), 65_535],
          ["u32", p.u32.sequence(), 4_294_967_295],
          ["u64", p.u64.sequence(), (1n << 64n) - 1n],
          ["u128", p.u128.sequence(), (1n << 128n) - 1n],
        ] as const;
        for (const [name, sequence, maximum] of cases) {
          const Width = store({
            table: `sequence_${name}`,
            db,
            schema: {
              id: key.primary(p.string, { generate: false }),
              number: sequence,
            },
          });
          await Width.create();
          try {
            const predecessor = is.bigint(maximum) ? maximum - 1n : maximum - 1;
            await Width.insert({
              id: "predecessor", number: predecessor,
            } as any);
            const generated = await Width.insert({ id: "maximum" });
            assert(generated.number).equals(maximum);
            assert((await Width.get("maximum")).number).equals(maximum);
            await throws(assert, Code.sequence_exhausted,
              () => Width.insert({ id: "overflow" }));
          } finally {
            await Width.drop();
          }
        }
      });
  }

  test.case("insert type accepts explicit undefined for write-optional fields",
            assert => {
    const insert: {
      age?: number | undefined;
      id?: string | undefined;
      name?: string | undefined;
      lastname?: string | undefined;
    } = {
      age: undefined,
      id: undefined,
      name: undefined,
      lastname: undefined,
    };
    assert(insert).type<typeof User.Insert>();
    const record: typeof User.Insert = {
      age: undefined,
      id: undefined,
      name: undefined,
      lastname: undefined,
    };
    void record;
  });

  test.case("insert type survives omit", assert => {
    const insert: Omit<typeof User.Insert, "name"> = {
      age: undefined,
      id: undefined,
      lastname: undefined,
    };
    assert(insert).type<Omit<typeof User.Insert, "name">>();
  });

  $store("insert: empty batch is a no-op", User, async assert => {
    const inserted = await User.insert([]);
    assert(inserted).equals([]);
    assert(await User.count()).equals(0);
  });

  $store("insert: batch preserves defaults, keys and order", User,
    async assert => {
      const records = [
        { age: 20, name: "First" },
        { age: 30 },
        { age: 40, name: "Third" },
      ];
      const before = structuredClone(records);
      const inserted = await User.insert(records);

      assert(inserted.map(record => record.name))
        .equals(["First", "Donald", "Third"]);
      assert(new Set(inserted.map(record => record.id)).size).equals(3);
      assert(records).equals(before);
      assert(await User.count()).equals(3);
    });

  $store("insert: concurrent batches generate distinct keys", User,
    async assert => {
      const [first, second] = await Promise.all([
        User.insert([{ name: "First" }, { name: "Second" }]),
        User.insert([{ name: "Third" }, { name: "Fourth" }]),
      ]);
      const inserted = [...first, ...second];
      assert(new Set(inserted.map(record => record.id)).size).equals(4);
      assert(await User.count()).equals(4);
    });

  $store("insert: validates the entire batch before writing", User,
    async assert => {
      await throws(assert, Code.wrong_type, () => User.insert([
        { name: "Valid" },
        { name: 1 as any },
      ]));
      assert(await User.count()).equals(0);
    });

  $store("insert: duplicate batch is atomic", User, async assert => {
    const id = crypto.randomUUID();
    try {
      await User.insert([
        { id, name: "First" },
        { id, name: "Duplicate" },
      ]);
    } catch { /* expected database constraint error */ }
    assert(await User.count()).equals(0);
  });

  const UserN = store({
    table: "user_n",
    db,
    schema: {
      id: key.primary(p.u32),
      age: p.u8.optional(),
      lastname: p.string.optional(),
      name: p.string.default("Donald"),
    },
  });

  const UserB = store({
    table: "user_b",
    db,
    schema: {
      id: key.primary(p.u128),
      age: p.u8.optional(),
      lastname: p.string.optional(),
      name: p.string.default("Donald"),
    },
  });

  const USER_RECORDS = Object.values(USERS);
  const USER_STORES = [User, UserN, UserB] as const;

  for (const S of [UserN, UserB] as const) {
    $store(`insert: batch generates ordered ${S.table} keys`, S,
      async assert => {
        const insert = S.insert.bind(S) as (
          records: readonly { name: string }[],
        ) => Promise<Array<{ id: unknown; name: string }>>;
        const [inserted, concurrent] = await Promise.all([
          insert([
            { name: "First" },
            { name: "Second" },
            { name: "Third" },
          ]),
          insert([{ name: "Fourth" }, { name: "Fifth" }]),
        ]);
        assert(inserted.map(record => record.name))
          .equals(["First", "Second", "Third"]);
        const ids = [...inserted, ...concurrent].map(record => record.id);
        assert(new Set(ids).size).equals(5);
        assert(await S.count()).equals(5);
      });
  }

  const Status = p.enum({ UNCONFIRMED: 0, CONFIRMED: 1 });

  const Type = store({
    table: "type",
    db,
    schema: {
      id: key.primary(p.uuid),
      blob: p.blob.optional(),
      boolean: p.boolean.optional(),
      date: p.date.optional(),
      f32: p.f32.optional(),
      f64: p.f64.optional(),
      i128: p.i128.optional(),
      i16: p.i16.optional(),
      i32: p.i32.optional(),
      i64: p.i64.optional(),
      i8: p.i8.optional(),
      string: p.string.optional(),
      u128: p.u128.optional(),
      u16: p.u16.optional(),
      u32: p.u32.optional(),
      u64: p.u64.optional(),
      u8: p.u8.optional(),
      json: p.json().optional(),
      json_dict: p.json().dict().optional(),
      status: Status.optional(),
    },
  });

  // this stresses identifier quoting in CREATE/INSERT/SELECT/UPDATE/DELETE
  const Reserved = store({
    // deliberately reserved-like table name
    table: "select",
    db,
    schema: {
      id: key.primary(p.uuid),
      // deliberately reserved-looking column name
      order: p.u8.optional(),
      name: p.string,
    },
  });

  const Author = store({
    table: "author",
    db,
    schema: {
      id: key.primary(p.uuid),
      name: p.string,
      articles: relation.many({ table: "article", by: "author_id" }),
      profile: relation.one({ table: "profile", by: "author_id" }),
    },
  });

  /*const AuthorWithJSON = store({
    name: "author_json",
    db,
    schema: {
      id: key.primary(p.uuid),
      name: p.string,
      meta: p.json(p({ views: p.u32, tags: p.array(p.string) })),
      notes: p.json(),  // untyped
    },
  });*/

  const Article = store({
    table: "article",
    db,
    schema: {
      id: key.primary(p.uuid),
      title: p.string,
      author_id: key.foreign(p.uuid),
      author: relation.one({ table: "author", by: "author_id", reverse: true }),
    },
  });

  const Profile = store({
    db,
    table: "profile",
    schema: {
      id: key.primary(p.uuid),
      bio: p.string,
      url: p.url.optional(),
      author_id: key.foreign(p.uuid),
      author: relation.one({ table: "author", by: "author_id", reverse: true }),
    },
  });

  const CodeProject = store({
    table: "code_project",
    db,
    schema: {
      id: key.primary(p.uuid),
      code: p.string
        .trim()
        .lowercase()
        .check(
          value => /^[a-z][a-z0-9]{2,31}$/.test(value),
          "Use 3-32 lowercase letters or numbers, starting with a letter",
        ),
    },
  });

  /**
   * Keep schema lifecycle local to each case. Conformance cases alter and drop
   * schemas, and DDL rollback differs across adapters, so suite-shared tables
   * would weaken isolation. Reduce remote round trips instead by creating only
   * the tables a case uses and seeding records with Store batch operations.
   */
  function $store<S extends Store<any>>(label: string, s: S, body: Body) {
    test.case(label, async assert => {
      await s.create();
      try {
        await body(assert);
      } finally {
        await s.drop();
      }
    });
  }

  function $user(
    label: string,
    body: Body,
    stores: readonly Store<any>[] = [User],
  ) {
    test.case(label, async assert => {
      for (const S of stores) await S.create();

      try {
        for (const S of stores) await S.insert(USER_RECORDS);
        await body(assert);
      } finally {
        for (const S of stores) await S.drop();
      }
    });
  }

  function $user$(label: string, body: Body) {
    $user(`security: ${label}`, body);
  }

  function $type(label: string, body: Body) {
    $store(`type: ${label}`, Type, body);
  }

  function $rel(label: string, body: Body) {
    test.case(`relation: ${label}`, async assert => {
      await Author.create();
      await Article.create();
      await Profile.create();

      try {
        const [john, bob, ned] = await Author.insert([
          { name: "John" },
          { name: "Bob" },
          { name: "Ned" },
        ]);
        const jid = john.id;
        const bid = bob.id;
        const nid = ned.id;

        const ts = ["foo a", "foo c", "foo d", "foo e", "foo f", "foo g"];
        await Article.insert([
          { title: "John First Post", author_id: jid },
          { title: "John Second Post", author_id: jid },
          { title: "Bob Only Post", author_id: bid },
          ...ts.map(title => ({ title, author_id: jid })),
          { title: "bar x", author_id: jid },
          { title: "foo b", author_id: bid },
          { title: "bar y", author_id: bid },
          { title: "bar z", author_id: nid },
        ]);

        await Profile.insert({
          bio: "John is a writer",
          url: new URL("https://example.com/john"),
          author_id: jid,
        });

        await body(assert);
      } finally {
        await Profile.drop();
        await Article.drop();
        await Author.drop();
      }
    });
  }

  function $rel$(label: string, body: Body) {
    $rel(`security: ${label}`, body);
  }
  function security_pair<Base, With>(
    base_prefix: "where" | "find",
    label: string,
    mk: () => { base: Base; with: With },
    run_base: (base: Base) => Promise<any>,
    run_with: (w: With) => Promise<any>,
    expected: Code,
  ) {
    const run = throws;

    $user$(`${base_prefix}: ${label}`, async assert => {
      const { base } = mk();
      await run(assert, expected, () => run_base(base));
    });

    $rel$(`with: ${base_prefix}: ${label}`, async assert => {
      const { with: w } = mk();
      await run(assert, expected, () => run_with(w));
    });
  }

  function bad_where(
    label: string,
    mk: () => { base: Dict; with: Dict },
    expected: Code,
  ) {
    return security_pair(
      "where",
      label,
      mk,
      base => User.find({ where: base }),
      w => Author.find({
        with: { articles: { store: Article, where: w as any } },
      }),
      expected,
    );
  }

  function bad_select(
    label: string,
    mk: () => { base: any; with: any },
    expected: Code,
  ) {
    return security_pair(
      "find",
      label,
      mk,
      base => User.find({ select: base }),
      w => Author.find({ with: { articles: { store: Article, select: w } } }),
      expected,
    );
  }

  function bad_sort(
    label: string,
    mk: () => { base: any; with: any },
    expected: Code,
  ) {
    return security_pair(
      "find",
      label,
      mk,
      base => User.find({ sort: base }),
      w => Author.find({ with: { articles: { store: Article, sort: w } } }),
      expected,
    );
  }

  $store("insert", User, async assert => {
    const donald = await User.insert({ age: 30, name: "Donald" });
    assert(donald).type<{
      id: string;
      age?: number;
      lastname?: string;
      name: string;
    }>();
    assert(await User.has(donald.id)).true();

    const ryan = await User.insert({ age: 40, name: "Ryan" });
    assert(await User.has(donald.id)).true();
    assert(await User.has(ryan.id)).true();
  });

  $store("insert: primary key is optional (string)", User, async assert => {
    const user = await User.insert({ name: "Test" });
    assert(user.id).type<string>();
    assert(await User.has(user.id)).true();
  });

  $store("insert: primary key is optional (number)", UserN, async assert => {
    const user = await UserN.insert({ name: "Test" });
    assert(user.id).type<number>();
    assert(await UserN.has(user.id)).true();
  });

  $store("insert: primary key is optional (bigint)", UserB, async assert => {
    const user = await UserB.insert({ name: "Test" });
    assert(user.id).type<bigint>();
    assert(await UserB.has(user.id)).true();
  });

  const ManualUser = store({
    table: "manual_user",
    db,
    schema: {
      id: key.primary(p.uuid, { generate: false }),
      name: p.string,
    },
  });

  $store("insert: generate=false requires PK", ManualUser, async assert => {
    await throws(assert, Code.pk_required, () => {
      return ManualUser.insert({ name: "Test" });
    });
  });

  $store("insert: generate=false accepts provided PK", ManualUser,
    async assert => {
      const id = "4d0996db-bda9-4f95-ad7c-7075b10d4ba6";
      const user = await ManualUser.insert({ id, name: "Test" });
      assert(user.id).equals(id);
      assert(await ManualUser.has(id)).true();
    });

  $store("insert: defaults apply", User, async assert => {
    const u = await User.insert({} as any);
    assert(u.name).equals("Donald");
  });

  $store("insert: reject null values", User, async assert => {
    await throws(assert, Code.null_not_allowed, () => {
      // lastname is optional, but null is forbidden on insert
      return User.insert({ name: "Nullman", lastname: null } as any);
    });
  });

  $store("insert: explicit undefined on optional field is allowed", User,
    async assert => {
      const u = await User.insert({ name: "Test", lastname: undefined });
      assert(await User.has(u.id)).true();
      const [got] = await User.find({ where: { id: u.id } });
      assert(got.lastname).undefined();
    });

  $store("insert: parses and normalizes values", CodeProject, async assert => {
    const project = await CodeProject.insert({ code: " MyApp123 " });

    assert(project.code).equals("myapp123");
    const [got] = await CodeProject.find({ where: { id: project.id } });
    assert(got.code).equals("myapp123");
  });

  $store("insert: check errors are field errors", CodeProject, async assert => {
    try {
      await CodeProject.insert({ code: " 12 " });
      assert(false).true();
    } catch (error) {
      assert((error as any).toJSON()).equals({
        "/code": {
          type: "invalid_format",
          message: "Use 3-32 lowercase letters or numbers, "
            + "starting with a letter",
          messages: [
            "Use 3-32 lowercase letters or numbers, starting with a letter",
          ],
        },
      });
    }
  });

  $user("find: empty object equals no options", async assert => {
    const a = await User.find();
    const b = await User.find({});
    assert(a.length).equals(b.length);
  });

  $user("find: $like: handles regex metacharacters", async assert => {
    await User.insert({ name: "A[1]" });

    const got = await User.find({
      where: { name: { $like: "A[1]" } },
      select: ["name"],
    });

    assert(got.length).equals(1);
    assert(got[0].name).equals("A[1]");
  });

  $user("find: types", async assert => {
    const where = { name: "Ryan" };
    assert(await User.find({ where })).type<{
      id: string;
      age?: number;
      lastname?: string;
      name: string;
    }[]>();
    assert(await UserN.find({ where })).type<{
      id: number;
      age?: number;
      lastname?: string;
      name: string;
    }[]>();
    assert(await UserB.find({ where })).type<{
      id: bigint;
      age?: number;
      lastname?: string;
      name: string;
    }[]>();
  }, USER_STORES);

  $user("find: select narrows type", async assert => {
    const select = ["id", "name"] as const;

    const users = await User.find({ select });
    assert(users).type<{ id: string; name: string }[]>();

    const users_n = await UserN.find({ select });
    assert(users_n).type<{ id: number; name: string }[]>();

    const users_b = await UserB.find({ select });
    assert(users_b).type<{ id: bigint; name: string }[]>();
  }, USER_STORES);

  $user("find: basic query", async assert => {
    const result = await User.find({ where: { name: "Ryan" } });
    assert(result.length).equals(1);
  });

  $user("find: sorting by multiple fields", async assert => {
    // sorting by multiple fields: age descending, then Lastname ascending
    const sorted = await User.find({
      select: ["age", "name"],
      sort: { age: "desc", lastname: "asc" },
    });

    assert(sorted.length).equals(5);
    ["ben", "paul", "ryan", "donald", "jeremy"].forEach((user, i) => {
      assert(sorted[i]).equals(pick(USERS[user as User], "name", "age"));
    });

    const descending = await User.find({
      select: ["age", "name"],
      sort: { age: "desc", lastname: "desc" },
    });
    const descended = ["ben", "ryan", "paul", "donald", "jeremy"];
    descended.forEach((user, i) => {
      assert(descending[i]).equals(pick(USERS[user as User], "name", "age"));
    });
  });

  $user("find: sorting ascending and descending", async assert => {
    const ascending = await User.find({
      select: ["age", "name"],
      sort: { age: "asc" },
      limit: 2,
    });

    const ascended = ["jeremy", "donald"];
    ascended.forEach((user, i) => {
      assert(ascending[i]).equals(pick(USERS[user as User], "name", "age"));
    });

    const descending = await User.find({
      select: ["age", "name"],
      sort: { age: "desc" },
      limit: 1,
    });

    assert(descending[0]).equals(pick(USERS.ben, "name", "age"));
  });

  $user("find: null criteria uses IS NULL semantics", async assert => {
    // inserted fixtures include Jeremy without a lastname (NULL in DB)
    // querying with { lastname: null } should find him
    const rows = await User.find({
      select: ["name", "lastname"],
      where: { lastname: null },
      sort: { name: "asc" },
    });
    assert(rows.length).equals(1);

    if (rows.length > 0) {
      assert(rows[0].name).equals("Just Jeremy");
    }
  });

  $user("find: $like operator for strings", async assert => {
    const prefix = await User.find({ where: { name: { $like: "J%" } } });
    assert(prefix.length).equals(1);
    if (prefix.length > 0) assert(prefix[0].name).equals("Just Jeremy");

    const suffix = await User.find({ where: { lastname: { $like: "%er" } } });
    assert(suffix.length).equals(2);
    const lastnames = suffix.map(u => u.lastname).sort();
    assert(lastnames).equals(["Miller", "Miller"]);

    const contains = await User.find({ where: { name: { $like: "%on%" } } });
    assert(contains.length).equals(1);
    if (contains.length > 0) assert(contains[0].name).equals("Donald");

    const exact = await User.find({ where: { name: { $like: "Ryan" } } });
    assert(exact.length).equals(1);
    if (exact.length > 0) assert(exact[0].name).equals("Ryan");

    const none = await User.find({ where: { name: { $like: "xyz%" } } });
    assert(none.length).equals(0);
  });

  $user("find: $like with null/undefined fields", async assert => {
    // Jeremy has no lastname (null), should not match ANY $like patterns
    const results = await User.find({
      where: { lastname: { $like: "%ll%" } },
    });
    assert(results.length).equals(2); // Ben, Paul

    const names = results.map(u => u.name).sort();
    assert(names).equals(["Ben", "Paul"]);
  });

  $user("find: $like: reject non-string types", async assert => {
    await throws(assert, Code.operator_unknown, () => {
      // age is u8, should not accept $like
      return User.find({ where: { age: { $like: "30%" } } } as any);
    });
  });

  $user("update: single record", async assert => {
    const [donald] = (await User.find({ where: { name: "Donald" } }));

    await User.update(donald.id, { set: { age: 35 } });

    const [updated] = (await User.find({ where: { name: "Donald" } }));
    assert(updated.age).equals(35);
    assert(updated).equals({ ...USERS.donald, age: 35, id: donald.id });
  });

  $store("update: parses and normalizes values", CodeProject, async assert => {
    const project = await CodeProject.insert({ code: "abc" });

    await CodeProject.update(project.id, { set: { code: " MyApp123 " } });

    const updated = await CodeProject.get(project.id);
    assert(updated.code).equals("myapp123");
  });

  $store("update: check errors are field errors", CodeProject, async assert => {
    const project = await CodeProject.insert({ code: "abc" });

    try {
      await CodeProject.update(project.id, { set: { code: " 12 " } });
      assert(false).true();
    } catch (error) {
      assert((error as any).toJSON()).equals({
        "/code": {
          type: "invalid_format",
          message: "Use 3-32 lowercase letters or numbers, "
            + "starting with a letter",
          messages: [
            "Use 3-32 lowercase letters or numbers, starting with a letter",
          ],
        },
      });
    }
  });

  $user("update: unset fields", async assert => {
    const [donald] = (await User.find({ where: { name: "Donald" } }));

    assert(donald.age).equals(30);
    await User.update(donald.id, { set: { age: null } });

    const [updated] = (await User.find({ where: { name: "Donald" } }));
    assert(updated.age).undefined();

    const [paul] = (await User.find({ where: { name: "Paul" } }));
    await User.update(paul.id, { set: { age: null, lastname: null } });

    const [updated_paul] = (await User.find({ where: { name: "Paul" } }));
    assert(updated_paul).equals({ id: updated_paul.id, name: "Paul" });
  });

  $user("update: cannot unset required fields", async assert => {
    const [donald] = await User.find({ where: { name: "Donald" } });

    await throws(assert, Code.null_not_allowed, () => {
      // name is required (non-nullable) -> cannot be unset
      return User.update(donald.id, { set: { name: null } } as any);
    });
  });

  $user("update: cannot unset required fields (multi-update)", async assert => {
    await throws(assert, Code.null_not_allowed, () => {
      return User.update({
        where: { name: { $like: "D%" } },
        set: { name: null },
      } as any);
    });
  });

  $user("update: multiple records", async assert => {
    const n_updated = await User.update({
      where: { age: 40 },
      set: { age: 45 },
    });

    assert(n_updated).equals(2);

    const updated = await User.find({ where: { age: 45 } });
    assert(updated.length).equals(2);
  });

  $user("update: where and changeset share a column", async assert => {
    // Donald has age 30; update age using criteria on the same column
    const n = await User.update({ where: { age: 30 }, set: { age: 31 } });
    assert(n).equals(1);

    assert(await User.count({ where: { age: 30 } })).equals(0);
    assert(await User.count({ where: { age: 31 } })).equals(1);

    const [donald] = await User.find({ where: { name: "Donald" } });
    assert(donald.age).equals(31);
  });

  $rel("count: no with", async assert => {
    await throws(assert, Code.count_with_invalid, async () => {
      await Author.count({ with: { articles: true } } as any);
    });
  });

  $user("update: update all", async assert => {
    await User.update({ set: { age: 99 } });
    const users = await User.find();
    for (const user of users) assert(user.age!).equals(99);
  });

  $user("update: $like criteria", async assert => {
    // update all users whose names start with "J"
    const updated = await User.update({
      where: { name: { $like: "J%" } },
      set: { age: 25 },
    });
    assert(updated).equals(1);

    const jeremy = await User.find({ where: { name: "Just Jeremy" } });
    assert(jeremy[0].age).equals(25);
  });

  $user("delete: single record", async assert => {
    const [donald] = await User.find({ where: { name: "Donald" } });
    await User.delete(donald.id);

    const deleted = await User.find({ where: { name: "Donald" } });
    assert(deleted.length).equals(0);
  });

  $user("delete: multiple records", async assert => {
    const n = await User.delete({ where: { age: 40 } });
    assert(n).equals(2);

    const remaining = await User.find({ sort: { age: "asc" } });
    assert(remaining.length).equals(3);
    assert(remaining[0].name).equals("Just Jeremy");
  });

  $user("delete: $like criteria", async assert => {
    // delete all users with "Miller" lastname
    const deleted = await User.delete({
      where: { lastname: { $like: "%Miller%" } },
    });
    assert(deleted).equals(2);

    const remaining = await User.find();
    assert(remaining.length).equals(3);

    const remainingNames = remaining.map(u => u.name).sort();
    assert(remainingNames).equals(["Donald", "Just Jeremy", "Ryan"]);
  });

  $user("count", async assert => {
    assert(await User.count()).equals(5);
    assert(await User.count({ where: { name: "Ryan" } })).equals(1);
    assert(await User.count({ where: { age: 40 } })).equals(2);
    assert(await User.count({ where: { age: 30 } })).equals(1);
    assert(await User.count({ where: { age: 35 } })).equals(0);
  });

  $user("count: $like operator", async assert => {
    assert(await User.count({ where: { name: { $like: "J%" } } })).equals(1);
    assert(await User.count({ where: { lastname: { $like: "%er" } } }))
      .equals(2);
    assert(await User.count({ where: { name: { $like: "%xyz%" } } }))
      .equals(0);
  });

  $user("has", async assert => {
    const [donald] = await User.find({ where: { name: "Donald" } });

    assert(await User.has(donald.id)).true();
    await User.delete(donald.id);
    assert(await User.has(donald.id)).false();
  });

  $type("boolean", async assert => {
    const t = await Type.insert({ boolean: true });
    assert(t.boolean).equals(true);
    assert((await Type.get(t.id)).boolean).equals(true);

    await Type.update(t.id, { set: { boolean: false } });
    assert((await Type.get(t.id)).boolean).equals(false);
  });

  $type("string", async assert => {
    const t = await Type.insert({ string: "foo" });
    assert(t.string).equals("foo");
    assert((await Type.get(t.id)).string).equals("foo");

    await Type.update(t.id, { set: { string: "bar" } });
    assert((await Type.get(t.id)).string).equals("bar");
  });

  $type("date", async assert => {
    const now = new Date();
    const t = await Type.insert({ date: now });
    assert(t.date?.getTime()).equals(now.getTime());
    assert((await Type.get(t.id)).date?.getTime()).equals(now.getTime());

    const next = new Date();

    await Type.update(t.id, { set: { date: next } });
    assert((await Type.get(t.id)).date).equals(next);
  });

  $type("f32", async assert => {
    const t = await Type.insert({ f32: 1.5 });
    assert(t.f32).equals(1.5);
    assert((await Type.get(t.id)).f32).equals(1.5);

    await Type.update(t.id, { set: { f32: 123456.75 } });
    assert((await Type.get(t.id)).f32).equals(123456.75);
  });

  $type("f64", async assert => {
    const f1 = 123456.78901;
    const t = await Type.insert({ f64: f1 });
    assert(t.f64).equals(f1);
    assert((await Type.get(t.id)).f64).equals(f1);

    await Type.update(t.id, { set: { f32: 1.5 } });
    assert((await Type.get(t.id)).f32).equals(1.5);
  });

  [8, 16, 32].forEach(n => {
    $type(`i${n}`, async assert => {
      const k = `i${n}`;

      // lower bound
      const lb = -(2 ** (n - 1));
      const t = await Type.insert({ [k]: lb });
      assert(t[test.any(k)]).equals(lb);
      assert((await Type.get(t.id))[test.any(k)]).equals(lb);

      // upper bound
      const ub = 2 ** (n - 1) - 1;
      await Type.update(t.id, { set: { [k]: ub } });
      assert((await Type.get(t.id))[test.any(k)]).equals(ub);
    });

    $type(`u${n}`, async assert => {
      const k = `u${n}`;

      // lower bound
      const lb = 0;
      const t = await Type.insert({ [k]: lb });
      assert(t[test.any(k)]).equals(lb);
      assert((await Type.get(t.id))[test.any(k)]).equals(lb);

      // upper bound
      const ub = 2 ** n - 1;
      await Type.update(t.id, { set: { [k]: ub } });
      assert((await Type.get(t.id))[test.any(k)]).equals(ub);
    });
  });

  $type("enum: stores and retrieves by underlying value", async assert => {
    const t = await Type.insert({ status: Status.CONFIRMED });
    assert(t.status).equals(1);
    assert((await Type.get(t.id)).status).equals(1);
  });

  $type("enum: round-trips both declared members", async assert => {
    const u = await Type.insert({ status: Status.UNCONFIRMED });
    const c = await Type.insert({ status: Status.CONFIRMED });

    assert((await Type.get(u.id)).status).equals(0);
    assert((await Type.get(c.id)).status).equals(1);
  });

  $type("enum: update changes stored value", async assert => {
    const t = await Type.insert({ status: Status.UNCONFIRMED });
    await Type.update(t.id, { set: { status: Status.CONFIRMED } });
    assert((await Type.get(t.id)).status).equals(Status.CONFIRMED);
  });

  $type("enum: rejects value outside declared set", async assert => {
    try {
      // 2 is a valid u8 but not a declared enum member
      await Type.insert({ status: 2 as any });
      assert("[did not throw]").equals("[threw]");
    } catch (e) {
      assert((e as Error).message).type<string>();
    }
  });

  $type("enum: nameOf resolves stored value to its key", async assert => {
    const t = await Type.insert({ status: Status.CONFIRMED });
    const got = await Type.get(t.id);
    assert(Status.nameOf(got.status!)).equals("CONFIRMED");
  });

  $type("enum: optional field can be omitted", async assert => {
    const t = await Type.insert({ string: "no-status" });
    assert(t.status).undefined();
    assert((await Type.get(t.id)).status).undefined();
  });

  $type("enum: where clause matches on underlying value", async assert => {
    await Type.insert({ string: "enum-where", status: Status.CONFIRMED });
    await Type.insert({ string: "enum-where", status: Status.UNCONFIRMED });

    const confirmed = await Type.find({
      where: { string: "enum-where", status: Status.CONFIRMED },
    });
    assert(confirmed.length).equals(1);
    assert(confirmed[0].status).equals(Status.CONFIRMED);
  });

  [64n, 128n].forEach(i => {
    $type(`i${i}`, async assert => {
      const k = `i${i}`;

      // lower bound
      const lb = -(2n ** (i - 1n));
      const t = await Type.insert({ [k]: lb });
      assert(t[test.any(k)]).equals(lb);
      assert((await Type.get(t.id))[test.any(k)]).equals(lb);

      // upper bound
      const ub = 2n ** (i - 1n) - 1n;
      const tu = await Type.insert({ [k]: ub });
      assert(tu[test.any(k)]).equals(ub);
      assert((await Type.get(tu.id))[test.any(k)]).equals(ub);
    });

    $type(`u${i}`, async assert => {
      const k = `u${i}`;

      // lower bound
      const lb = 0n;
      const t = await Type.insert({ [k]: lb });
      assert(t[test.any(k)]).equals(lb);
      assert((await Type.get(t.id))[test.any(k)]).equals(lb);

      // upper bound
      const ub = 2n ** i - 1n;
      const tu = await Type.insert({ [k]: ub });
      assert(tu[test.any(k)]).equals(ub);
      assert((await Type.get(tu.id))[test.any(k)]).equals(ub);
    });
  });

  $user$("find: reject non-array select", async assert => {
    await throws(assert, Code.select_invalid, () => {
      return User.find({ select: {} as any });
    });
  });

  $user$("find: projection limits fields", async assert => {
    const records = await User.find({ select: ["id", "name"] });
    assert(records.length).equals(5);
    for (const r of records) {
      // only id + name must be present
      assert(Object.keys(r).toSorted()).equals(["id", "name"].toSorted());
    }
  });

  $user$("update: reject unknown field on set", async assert => {
    const [donald] = await User.find({ where: { name: "Donald" } });
    await throws(assert, Code.field_unknown, () => {
      return User.update(donald.id, { set: { nope: 1 } } as any);
    });
  });

  $user$("update: reject empty set object", async assert => {
    const [donald] = await User.find({ where: { name: "Donald" } });
    await throws(assert, Code.set_empty, () => {
      return User.update(donald.id, { set: {} } as any);
    });
  });

  $user$("update: reject updating primary key", async assert => {
    const [donald] = await User.find({ where: { name: "Donald" } });
    await throws(assert, Code.pk_immutable, () => {
      return User.update(donald.id, { set: { id: "nope" } } as any);
    });
  });

  $user$("update: reject missing set", async assert => {
    await throws(assert, Code.set_empty, () => {
      return User.update({ where: { name: "Donald" } } as any);
    });
  });

  $user$("delete: reject missing where", async assert => {
    await throws(assert, Code.where_required, () => {
      return User.delete({} as any);
    });
  });

  $user$("inject invalid identifier (where)", async assert => {
    // attempted injection via bogus key
    await throws(assert, Code.identifier_invalid, () => {
      return User.find({ where: { "name; DROP TABLE user;": "x" } } as any);
    });
  });

  $user$("inject invalid identifier (select)", async assert => {
    await throws(assert, Code.identifier_invalid, () => {
      return User.find({ select: ["name; DROP TABLE user;"] as any });
    });
  });

  $user$("value safety: does not interpolate values", async assert => {
    const evil = "x' ; DROP TABLE user; --";

    // should just behave like a normal string compare (0 matches), not explode
    const rows = await User.find({ where: { name: evil } });
    assert(rows.length).equals(0);

    // table should still exist / be queryable
    assert(await User.count()).equals(5);
  });

  $user$("update respects unset / binding map", async assert => {
    const [paul] = await User.find({ where: { name: "Paul" } });
    // allowed, lastname is optional
    await User.update(paul.id, { set: { lastname: null } });
    const [after] = await User.find({
      select: ["id", "name", "lastname"],
      where: { id: paul.id },
    });
    assert(after.lastname).undefined();
  });

  $user$("count: reject unknown where column", async assert => {
    await throws(assert, Code.field_unknown, () => {
      return User.count({ where: { nope: 1 } } as any);
    });
  });

  $user$("$like: reject unknown field", async assert => {
    await throws(assert, Code.field_unknown, () => {
      return User.find({ where: { unknown: { $like: "test%" } } } as any);
    });
  });

  $user$("insert: reject unknown column", async assert => {
    await throws(assert, Code.field_unknown, () => {
      return User.insert({ name: "X", nope: 1 } as any);
    });
  });

  $user$("update: reject unknown where column", async assert => {
    await throws(assert, Code.field_unknown, () => User.update({
      where: { nope: 1 } as any,
      set: { age: 1 },
    }));
  });

  $user$("delete: reject unknown where column", async assert => {
    await throws(assert, Code.field_unknown, () =>
      User.delete({ where: { nope: 1 } as any }));
  });

  $user$("number operators: reject on non-number fields", async assert => {
    await throws(assert, Code.operator_unknown, () => {
      // name is string, should not accept $gte
      return User.find({ where: { name: { $gte: 10 } } as any });
    });
  });

  $user$("mixed operators: reject invalid combinations", async assert => {
    await throws(assert, Code.operator_unknown, () => {
      // can't mix string and number operators
      return User.find({ where: { name: { $like: "test%", $gte: 5 } } as any });
    });
  });

  $store("insert: reject null on required fields", User, async assert => {
    await throws(assert, Code.null_not_allowed, () => {
      // name is required, but passing null explicitly is still forbidden
      return User.insert({ name: null } as any);
    });
  });

  $store("insert: omission stores NULL", User, async assert => {
    const u = await User.insert({ name: "NoLast" });

    const [got] = await User.find({
      where: { id: u.id } as any,
      select: ["id", "name", "lastname"],
    });

    assert(got.id).equals(u.id);
    assert(got.name).equals("NoLast");

    // returned shape must not contain null
    assert(got.lastname).undefined();
  });

  $store("insert: default fields can be omitted", User, async assert => {
    // User has name: p.string.default("Donald")
    // should be insertable without providing name
    const user = await User.insert({ age: 30 });
    assert(user.name).equals("Donald");
  });

  $store("reserved table / column names", Reserved, async assert => {
    const a = await Reserved.insert({ name: "alpha", order: 1 });
    const b = await Reserved.insert({ name: "beta", order: 2 });

    const got = await Reserved.find({ where: { name: "alpha" } });
    assert(got.length).equals(1);
    assert(got[0]).equals({ id: a.id, name: "alpha", order: 1 });

    // update using the reserved column
    const n = await Reserved.update({
      where: { name: "beta" },
      set: { order: 9 },
    });
    assert(n).equals(1);

    const [after] = await Reserved.find({ where: { id: b.id } });
    assert(after.order).equals(9);

    // and delete to complete the cycle
    await Reserved.delete(a.id);
    assert(await Reserved.has(a.id)).false();
  });

  $rel("get with one (reverse)", async assert => {
    const articles = await Article.find();
    const article = await Article.get(articles[0].id, {
      with: {
        author: Author,
      },
    });

    assert(article).type<{
      id: string;
      title: string;
      author_id: string;
      author: null | {
        id: string;
        name: string;
      };
    }>();
    assert(article.author).not.null();
    assert(article.author?.name).defined();
  });

  $rel("get with many", async assert => {
    const [first] = await Author.find({ where: { name: "John" } });
    const john = await Author.get(first.id, { with: { articles: Article } });

    assert(john.articles).type<{
      id: string;
      title: string;
      author_id: string;
    }[]>();
    const titles = john.articles.map(a => a.title);
    assert(titles.includes("John First Post")).true();
    assert(titles.includes("John Second Post")).true();
  });

  $rel("get by id", async assert => {
    const [first] = await Author.find({ where: { name: "John" } });
    const john = await Author.get(first.id, { with: { profile: Profile } });

    assert(john.profile).not.null();
    assert(john.profile?.bio).equals("John is a writer");
  });

  $rel("get by id returns null when missing", async assert => {
    const [first] = await Author.find({ where: { name: "Bob" } });
    const bob = await Author.get(first.id, { with: { profile: Profile } });

    assert(bob.profile).null();
  });

  $rel("find", async assert => {
    const articles = await Article.find({
      where: { title: { $like: "% Post" } },
      with: { author: Author },
      sort: { title: "asc" },
    });

    assert(articles.length).equals(3);
    for (const article of articles) {
      assert(article.author).not.null();
      assert(article.author?.name).defined();
    }
  });

  $rel("try", async assert => {
    const [first] = await Article.find();
    const article = await Article.try(first.id, { with: { author: Author } });

    assert(article).defined();
    assert(article?.author).not.null();
  });

  $rel("many returns empty array when no matches", async assert => {
    // insert author with no articles
    const lonely = await Author.insert({ name: "Lonely" });
    const author = await Author.get(lonely.id, { with: { articles: Article } });

    assert(author.articles).type<{
      id: string;
      title: string;
      author_id: string;
    }[]>();
    assert(author.articles.length).equals(0);
  });

  $rel("multiple relations in one query", async assert => {
    const authors = await Author.find({ where: { name: "John" } });
    const john = await Author.get(authors[0].id, {
      with: {
        articles: Article,
        profile: Profile,
      },
    });

    const titles = john.articles.map(a => a.title);
    assert(titles.includes("John First Post")).true();
    assert(titles.includes("John Second Post")).true();
    assert(john.profile).not.null();
    assert(john.profile?.bio).equals("John is a writer");
  });

  $rel("no fields without 'with'", async assert => {
    const articles = await Article.find();
    const article = await Article.get(articles[0].id);

    assert("author" in article).false();
  });

  $rel("find: complex relation subqueries", async assert => {
    const SUBLIMIT = 5;

    const authors = await Author.find({
      select: ["id", "name"],
      sort: { name: "asc" },
      limit: 20,
      with: {
        articles: {
          store: Article,
          where: { title: { $like: "%foo%" } },
          select: ["id", "title"],
          sort: { title: "asc" },
          limit: SUBLIMIT,
        },
        profile: Profile,
      },
    });

    assert(authors).type<{
      id: string;
      name: string;
      articles: { id: string; title: string }[];
      profile: null | { id: string; bio: string; url?: URL; author_id: string };
    }[]>();

    // parents must *not* be filtered by relation where
    const base = await Author.find({
      select: ["id", "name"],
      sort: { name: "asc" },
      limit: 20,
    });
    assert(authors.map(r => r.name)).equals(base.map(r => r.name));

    // base projection is respected (only id/name + relation keys)
    for (const author of authors) {
      assert(Object.keys(author).toSorted()).equals(
        ["articles", "id", "name", "profile"].toSorted(),
      );
    }

    // per-parent relation correctness (filter + sort + limit)
    for (const author of authors) {
      // many => always array
      assert(is.array(author.articles)).true();

      // projection + filter enforcement on returned relation rows
      for (const article of author.articles) {
        assert(Object.keys(article).toSorted()).equals(["id", "title"]
          .toSorted());
        assert(article.title.includes("foo")).true();
      }

      // relation sort asc by title
      const titles = author.articles.map(a => a.title);
      assert([...titles].toSorted()).equals(titles);

      // relation limit is per-parent
      assert(author.articles.length <= SUBLIMIT).true();

      // compare against base query (same semantics, explicit per-parent)
      const expected = await Article.find({
        where: { author_id: author.id, title: { $like: "%foo%" } },
        select: ["id", "title"],
        sort: { title: "asc" },
      });
      const expected_titles = expected.slice(0, SUBLIMIT).map(a => a.title);
      assert(titles).equals(expected_titles);

      // profile: one => null or full record, FK must point back
      if (!is.null(author.profile)) {
        assert(Object.keys(author.profile).toSorted()).equals(
          ["author_id", "bio", "id", "url"].toSorted(),
        );
        assert(author.profile.author_id).equals(author.id);
      }
    }

    // ensure the inner limit was actually used (needs > SUBLIMIT matches)
    let used = false;
    for (const author of authors) {
      const n_foo = await Article.count({
        where: { author_id: author.id, title: { $like: "%foo%" } },
      });
      if (n_foo > SUBLIMIT) used = true;
    }
    assert(used).true();

    const john = authors.find(r => r.name === "John");
    if (is.defined(john)) {
      assert(john.profile).not.null();
      assert(john.profile?.bio).equals("John is a writer");
    }

    // parent with *zero* matching related rows must still be present,
    // and the many-relation must be [] (not missing / not null)
    const ned = authors.find(a => a.name === "Ned");
    assert(ned).defined();

    assert(ned!.articles).type<{ id: string; title: string }[]>();
    assert(ned!.articles.length).equals(0);

    // and one-relation should be null when missing
    assert(ned!.profile).null();
  });

  $rel("type: select narrows nested types", async assert => {
    const rows = await Author.find({
      select: ["id"],
      with: {
        profile: { store: Profile, select: ["bio"] },
        articles: { store: Article, select: ["title"] },
      },
    });

    assert(rows).type<{
      id: string;
      profile: null | { bio: string };
      articles: { title: string }[];
    }[]>();

    // runtime: selected base only has id (plus relation keys)
    for (const r of rows) assert("name" in r).false();
  });

  $rel$("with: reject unknown relation name", async assert => {
    await throws(assert, Code.relation_unknown, () => {
      return Author.find({ with: { nope: true } as any });
    });
  });

  $user("get/try: missing id", async assert => {
    const missing = "00000000-0000-4000-8000-000000000000";
    // const missing = `missing-${Date.now()}-${Math.random()}`;

    await throws(assert, Code.record_not_found, () => User.get(missing));
    assert(await User.try(missing)).undefined();
  });

  $rel("get/try: missing id (with relations)", async assert => {
    //const missing = `missing-${Date.now()}-${Math.random()}`;
    const missing = "00000000-0000-4000-8000-000000000000";

    await throws(assert, Code.record_not_found, () =>
      Article.get(missing, { with: { author: Author } }));
    assert(await Article.try(missing, {
      with: { author: Author },
    })).undefined();
  });

  $rel("get/try: missing id (+ parent)", async assert => {
    const missing = "00000000-0000-4000-8000-000000000000";
    //const missing = `missing-${Date.now()}-${Math.random()}`;

    await throws(assert, Code.record_not_found, () =>
      Author.get(missing, { with: { articles: Article, profile: Profile } }));
    assert(await Author.try(missing, {
      with: { articles: Article, profile: Profile },
    })).undefined();
  });

  $user("try: does not swallow invalid options", async assert => {
    const [u] = await User.find({ select: ["id"] });

    await throws(assert, Code.select_empty, () => {
      return User.try(u.id, { select: [] as any });
    });
  });

  $type("where: treat date as literal value (not operator)", async assert => {
    const d = new Date();

    const inserted = await Type.insert({ date: d });

    // to be treated as equality, not operator parsing.
    const got = await Type.find({ where: { date: new Date(d.getTime()) } });

    assert(got.length).equals(1);
    assert(got[0].id).equals(inserted.id);
  });

  $type("where: number operators ($gt/$gte/$lt/$lte/$ne)", async assert => {
    // use a marker to avoid cross-test interference if the DB isn't reset
    await Type.insert({ string: "ops-num", u8: 201 });
    await Type.insert({ string: "ops-num", u8: 202 });
    await Type.insert({ string: "ops-num", u8: 203 });

    const gt = await Type.find({
      where: { string: "ops-num", u8: { $gt: 201 } },
      sort: { u8: "asc" },
    });
    assert(gt.map(r => (r as any).u8)).equals([202, 203]);

    const between = await Type.find({
      where: { string: "ops-num", u8: { $gte: 202, $lt: 203 } },
    });
    assert(between.length).equals(1);
    assert((between[0] as any).u8).equals(202);

    const ne = await Type.find({
      where: { string: "ops-num", u8: { $ne: 202 } },
      sort: { u8: "asc" },
    });
    assert(ne.map(r => (r as any).u8)).equals([201, 203]);

    const lte = await Type.find({
      where: { string: "ops-num", u8: { $lte: 202 } },
      sort: { u8: "asc" },
    });
    assert(lte.map(r => (r as any).u8)).equals([201, 202]);
  });

  $type("where: bigint operators ($gt/$gte/$lt/$lte/$ne)", async assert => {
    await Type.insert({ string: "ops-big", u64: 201n });
    await Type.insert({ string: "ops-big", u64: 202n });
    await Type.insert({ string: "ops-big", u64: 203n });

    const gt = await Type.find({
      where: { string: "ops-big", u64: { $gt: 201n } },
      sort: { u64: "asc" },
    });
    assert(gt.map(r => (r as any).u64)).equals([202n, 203n]);

    const between = await Type.find({
      where: { string: "ops-big", u64: { $gte: 202n, $lt: 203n } },
    });
    assert(between.length).equals(1);
    assert((between[0] as any).u64).equals(202n);

    const ne = await Type.find({
      where: { string: "ops-big", u64: { $ne: 202n } },
      sort: { u64: "asc" },
    });
    assert(ne.map(r => (r as any).u64)).equals([201n, 203n]);
  });

  $type("where: datetime operators ($before/$after/$ne)", async assert => {
    const d1 = new Date("2020-01-01T00:00:00.000Z");
    const d2 = new Date("2020-01-02T00:00:00.000Z");
    const d3 = new Date("2020-01-03T00:00:00.000Z");

    await Type.insert({ string: "ops-date", date: d1 });
    await Type.insert({ string: "ops-date", date: d2 });
    await Type.insert({ string: "ops-date", date: d3 });

    const before = await Type.find({
      where: { string: "ops-date", date: { $before: d2 } },
      sort: { date: "asc" },
    });
    assert(before.map(r => (r as any).date.getTime())).equals([d1.getTime()]);

    const after = await Type.find({
      where: { string: "ops-date", date: { $after: d2 } },
      sort: { date: "asc" },
    });
    assert(after.map(r => (r as any).date.getTime())).equals([d3.getTime()]);

    const ne = await Type.find({
      where: { string: "ops-date", date: { $ne: d2 } },
      sort: { date: "asc" },
    });
    assert(ne.map(r => (r as any).date.getTime()))
      .equals([d1.getTime(), d3.getTime()]);
  });

  $type("where: operator validation errors", async assert => {
    await throws(assert, Code.operator_empty, () => {
      return Type.find({ where: { u8: {} as any } });
    });

    // string/time: only $like
    await throws(assert, Code.operator_unknown, () => {
      return Type.find({ where: { string: { $gt: 1 } as any } });
    });

    // number: no $like
    await throws(assert, Code.operator_unknown, () => {
      return Type.find({ where: { u8: { $like: "x" } as any } });
    });

    // datetime: no $gt
    await throws(assert, Code.operator_unknown, () => {
      return Type.find({ where: { date: { $gt: new Date() } as any } });
    });

    await throws(assert, Code.wrong_type, () => {
      return Type.find({ where: { u8: { $gt: "nope" } as any } });
    });

    await throws(assert, Code.wrong_type, () => {
      return Type.find({ where: { date: { $before: "nope" } as any } });
    });
  });

  $type("where: combined operators on same field", async assert => {
    await Type.insert({ string: "combo", u8: 100 });
    await Type.insert({ string: "combo", u8: 150 });
    await Type.insert({ string: "combo", u8: 200 });

    const results = await Type.find({
      where: {
        string: "combo",
        u8: { $gte: 150, $ne: 200 },
      },
      sort: { u8: "asc" },
    });
    assert(results.map(r => (r as any).u8)).equals([150]);
  });

  $type("json: opaque roundtrip", async assert => {
    const json = { a: 1, b: [true, "x"], c: null };
    const t = await Type.insert({ json });
    assert(t.json).equals(json);
    assert((await Type.get(t.id)).json).equals(json);
  });

  $type("json dictionary: Store roundtrip", async assert => {
    const json_dict = { permissions: ["read", { write: true }] };
    const row = await Type.insert({ json_dict });
    assert(row.json_dict).equals(json_dict);
    assert((await Type.get(row.id)).json_dict).equals(json_dict);
    await Type.update(row.id, { set: { json_dict: { read: true } } });
    assert((await Type.get(row.id)).json_dict).equals({ read: true });
  });

  $type("json: update", async assert => {
    const t = await Type.insert({ json: { x: 1 } });
    await Type.update(t.id, { set: { json: { x: 2, y: "hello" } } });
    assert((await Type.get(t.id)).json).equals({ x: 2, y: "hello" });
  });

  $type("json: nested object", async assert => {
    const value = { outer: { inner: { deep: true } } };
    const t = await Type.insert({ json: value });
    assert((await Type.get(t.id)).json).equals(value);
  });

  $type("json: array at root", async assert => {
    const value = [1, "two", false, null];
    const t = await Type.insert({ json: value });
    assert((await Type.get(t.id)).json).equals(value);
  });

  $type("json: null value unsets field", async assert => {
    const t = await Type.insert({ json: { x: 1 } });
    await Type.update(t.id, { set: { json: null } });
    assert((await Type.get(t.id)).json).undefined();
  });

  $type("json: empty object", async assert => {
    const t = await Type.insert({ json: {} });
    assert((await Type.get(t.id)).json).equals({});
  });

  $type("json: empty array", async assert => {
    const t = await Type.insert({ json: [] });
    assert((await Type.get(t.id)).json).equals([]);
  });

  $type("json: primitive string", async assert => {
    const t = await Type.insert({ json: "hello" });
    assert((await Type.get(t.id)).json).equals("hello");
  });

  $type("json: primitive number", async assert => {
    const t = await Type.insert({ json: 42 });
    assert((await Type.get(t.id)).json).equals(42);
  });

  $type("json: primitive float", async assert => {
    const t = await Type.insert({ json: 3.14 });
    assert((await Type.get(t.id)).json).equals(3.14);
  });

  $type("json: primitive boolean true", async assert => {
    const t = await Type.insert({ json: true });
    assert((await Type.get(t.id)).json).equals(true);
  });

  $type("json: primitive boolean false", async assert => {
    const t = await Type.insert({ json: false });
    assert((await Type.get(t.id)).json).equals(false);
  });

  $type("json: null inside object survives roundtrip", async assert => {
    const value = { a: 1, b: null };
    const t = await Type.insert({ json: value });
    assert((await Type.get(t.id)).json).equals({ a: 1, b: null });
  });

  $type("json: null inside array survives roundtrip", async assert => {
    const value = [1, null, "three"];
    const t = await Type.insert({ json: value });
    assert((await Type.get(t.id)).json).equals([1, null, "three"]);
  });

  $store("where: null matches omitted optional field", User, async assert => {
    const u = await User.insert({ name: "NoLast" });

    const rows = await User.find({
      where: { id: u.id, lastname: null } as any,
      select: ["id"],
    });

    assert(rows.length).equals(1);
    assert(rows[0].id).equals(u.id);
  });

  /*$store("json column: inferred type on insert", AuthorWithJSON,
   async assert => {
    const author = await AuthorWithJSON.insert({
      name: "John",
      articles: [{ title: "First", published: new Date() }],
      meta: { views: 0, tags: ["typescript"] },
    });

    assert(author).type<{
      id: string;
      name: string;
      articles?: { title: string; published: Date }[];
      meta?: { views: number; tags: string[] };
      notes?: JSONValue;
    }>();
  });

  $store("json column: inferred type on find", AuthorWithJSON, async assert => {
    const authors = await AuthorWithJSON.find();
    assert(authors).type<{
      id: string;
      name: string;
      articles?: { title: string; published: Date }[];
      meta?: { views: number; tags: string[] };
      notes?: JSONValue;
    }[]>();
  });

  $store("json column: inferred type on get", AuthorWithJSON, async assert => {
    const a = await AuthorWithJSON.insert({
      name: "John",
      articles: [{ title: "First", published: new Date() }],
      meta: { views: 0, tags: ["typescript"] },
    });
    const author = await AuthorWithJSON.get(a.id);

    assert(author.articles).type<{
      title: string; published: Date
    }[] | undefined>();
    assert(author.meta).type<{ views: number; tags: string[] } | undefined>();
    assert(author.notes).type<JSONValue | undefined>();

    // inner field access fully typed
    assert(author.articles?.[0].title).type<string | undefined>();
    assert(author.articles?.[0].published).type<Date | undefined>();
  });

  $store("json column: roundtrip preserves types", AuthorWithJSON,
    async assert => {
    const now = new Date();
    const a = await AuthorWithJSON.insert({
      name: "John",
      articles: [{ title: "First", published: now }],
      meta: { views: 42, tags: ["ts", "primate"] },
    });

    const author = await AuthorWithJSON.get(a.id);

    assert(author.articles?.[0].title).equals("First");
    assert(author.articles?.[0].published?.getTime()).equals(now.getTime());
    assert(author.meta?.views).equals(42);
    assert(author.meta?.tags).equals(["ts", "primate"]);
  });

  $store("json column: nested where is typed", AuthorWithJSON, async assert => {
    // these should compile
    await AuthorWithJSON.find({ where: { articles: { title: "First" } } });
    await AuthorWithJSON.find({ where: { meta: { views: { $gt: 10 } } } });
    await AuthorWithJSON.find({ where: { meta: { tags: { $like: "%ts%" } } } });

    // $contains always available, untyped
    await AuthorWithJSON.find({ where: {
      articles: { $contains: { title: "First" } } },
    });
  });*/

  $user("where: null matches unset via update", async assert => {
    const [paul] = await User.find({ where: { name: "Paul" } });

    await User.update(paul.id, { set: { lastname: null } });

    const rows = await User.find({
      where: { id: paul.id, lastname: null } as any,
      select: ["id"],
    });

    assert(rows.length).equals(1);
    assert(rows[0].id).equals(paul.id);
  });

  $user("find: $like: underscore is single-character *", async assert => {
    await User.insert({ name: "A1" });
    await User.insert({ name: "A12" });

    const one = await User.find({
      where: { name: { $like: "A_" } },
      select: ["name"],
      sort: { name: "asc" },
    });
    assert(one.map(r => r.name)).equals(["A1"]);

    const two = await User.find({
      where: { name: { $like: "A__" } },
      select: ["name"],
      sort: { name: "asc" },
    });
    assert(two.map(r => r.name)).equals(["A12"]);
  });

  $user("find: $like: question mark is literal", async assert => {
    await User.insert({ name: "A?" });
    await User.insert({ name: "A1" });

    const got = await User.find({
      where: { name: { $like: "A?" } },
      select: ["name"],
      sort: { name: "asc" },
    });

    // '?' means only one character
    assert(got.map(r => r.name)).equals(["A?"]);
  });

  $rel("try: does not swallow invalid relation name", async assert => {
    const [row] = await Article.find({ select: ["id"] });

    await throws(assert, Code.relation_unknown, () => {
      // programmer error: should throw, not return undefined
      return Article.try(row.id, { with: { nope: true } as any });
    });
  });

  $rel$("with: reject non-array relation select", async assert => {
    await throws(assert, Code.select_invalid, () => {
      return Author.find({
        with: {
          articles: {
            store: Article,
            select: {} as any, // must be array
          },
        },
      });
    });
  });

  $rel$("with: reject non-uint relation limit", async assert => {
    await throws(assert, Code.limit_invalid, () => {
      return Author.find({
        with: {
          articles: {
            store: Article,
            limit: -1 as any, // must be uint
          },
        },
      });
    });
  });

  $rel$("with: rejects store with wrong table", async assert => {
    // runtime check
    await throws(assert, Code.relation_table_mismatch, () => {
      return Author.find({
        with: {
          // Profile.table === "profile", expected "article"
          articles: Profile as any,
        },
      });
    });
  });

  $rel$("with: wrong table store is a type error", async assert => {
    await throws(assert, Code.relation_table_mismatch, () => {
      return Author.find({
        with: {
          // @ts-expect-error — Profile.table === "profile", expected "article"
          articles: Profile,
        },
      });
    });
  });

  test.case("with: missing store in query object is a type error",
    async assert => {
      await throws(assert, Code.relation_store_required, () => {
        return Author.find({
          with: {
            // @ts-expect-error — store is required in WithQuery
            articles: { where: { title: "foo" } },
          },
        });
      });
    });

  test.case("with: missing store throws at runtime", async assert => {
    await throws(assert, Code.relation_store_required, () => {
      return Author.find({
        with: {
          articles: { where: { title: "foo" } } as any,
        },
      });
    });
  });

  $rel("one relation returns null when FK missing", async assert => {
    const author_id = "4d0996db-bda9-4f95-ad7c-7075b10d4ba6";
    const orphan = await Article.insert({
      title: "Orphan",
      author_id,
    });

    const got = await Article.get(orphan.id, { with: { author: Author } });
    assert(got.author).null();
  });

  $user("get/try: happy path", async assert => {
    const [u] = await User.find({ where: { name: "Donald" } });

    const got = await User.get(u.id);
    assert(got.id).equals(u.id);

    const tried = await User.try(u.id);
    assert(tried?.id).equals(u.id);
  });

  $user$("find: unknown option keys throw", async assert => {
    await throws(assert, Code.option_unknown, () => {
      // wrong call-shape (looks like where but isn't nested)
      return User.find({ name: "John" } as any);
    });

    await throws(assert, Code.option_unknown, () => {
      // totally unknown option
      return User.find({ banana: true } as any);
    });
  });

  $user("find: $like is case-sensitive", async assert => {
    await User.insert({ name: "MiXeDCase" });

    const no = await User.find({ where: { name: { $like: "mixed%" } } });
    assert(no.length).equals(0);

    const yes = await User.find({ where: { name: { $like: "MiXeD%" } } });
    assert(yes.length).equals(1);
    assert(yes[0].name).equals("MiXeDCase");
  });

  $user("first: returns first matching record", async assert => {
    await User.insert({ name: "FirstLow", age: 1 });
    await User.insert({ name: "FirstHigh", age: 2 });

    const user = await User.first({
      where: { name: { $like: "First%" } },
      sort: { age: "desc" },
    });

    assert(user?.name).equals("FirstHigh");
  });

  $user("first: returns undefined when no record matches", async assert => {
    const user = await User.first({ where: { name: "MissingFirst" } });

    assert(user).undefined();
  });

  $user$("first: rejects limit", async assert => {
    await throws(assert, Code.first_limit_invalid, () => {
      return User.first({ limit: 10 } as any);
    });
  });

  $user("find: $ilike is case-insensitive", async assert => {
    await User.insert({ name: "MiXeDCase2" });

    const rows = await User.find({ where: { name: { $ilike: "mixed%" } } });
    assert(rows.length).equals(1);
    assert(rows[0].name).equals("MiXeDCase2");
  });

  $user$("get: unknown option keys throw", async assert => {
    const u = await User.insert({ name: "Guard", age: 1 } as any);

    await throws(assert, Code.option_unknown, () => {
      // get only accepts { select?, with? }
      return User.get((u as any).id, { where: { name: "Guard" } } as any);
    });

    await throws(assert, Code.option_unknown, () => {
      return User.get((u as any).id, { sort: { name: "asc" } } as any);
    });

    await throws(assert, Code.option_unknown, () => {
      return User.get((u as any).id, { banana: true } as any);
    });
  });

  $user$("inject invalid identifier (table name)", async assert => {

    await throws(assert, Code.identifier_invalid, () => {
      store({
        table: "users; DROP TABLE users",
        db,
        schema: {
          id: key.primary(p.uuid),
        },
      });
    });
  });

  $user("find: $like: literal percent sign", async assert => {
    await User.insert({ name: "100% complete" });
    await User.insert({ name: "100 complete" });

    const got = await User.find({
      where: { name: { $like: "100\\% complete" } },
      select: ["name"],
    });

    assert(got.length).equals(1);
    assert(got[0].name).equals("100% complete");
  });

  $user("find: $like: literal underscore", async assert => {
    await User.insert({ name: "file_name" });
    await User.insert({ name: "file1name" });

    const got = await User.find({
      where: { name: { $like: "file\\_name" } },
      select: ["name"],
    });

    assert(got.length).equals(1);
    assert(got[0].name).equals("file_name");
  });

  $rel("with + select (no id)", async assert => {
    const rows = await Author.find({
      select: ["name"],
      with: {
        articles: {
          store: Article, select: ["title"], sort: { title: "asc" },
        },
      },
      sort: { name: "asc" },
    });

    // no id leaked
    for (const r of rows) assert("id" in r).false();

    // but relations are loaded
    const john = rows.find(r => r.name === "John")!;
    assert(is.array(john.articles)).true();
    assert(john.articles.length).nequals(0);
  });

  $rel("with: relation fields are decoded (URL)", async assert => {
    const [first] = await Author.find({ where: { name: "John" } });

    const john = await Author.get(first.id, {
      with: { profile: Profile },
    });

    assert(john.profile).not.null();

    // this is the whole point: driver must unbind it
    assert(john.profile!.url).type<URL>();
    assert(is.url(john.profile!.url)).true();
    assert(john.profile!.url?.href).equals("https://example.com/john");
  });

  $rel("reverse one: with + select (no author_id) still loads relation",
    async assert => {
      const [row] = await Article.find({ select: ["id"] });

      const got = await Article.get(row.id, {
        select: ["title"], // intentionally omit author_id
        with: { author: Author },
      });

      assert("author_id" in got).false(); // stripped
      assert(got.author).not.null();
    });

  $rel("with: joined relations decode URL fields (base + rel)",
    async assert => {
      const Parent = store({
        table: "j_parent",
        db,
        schema: {
          id: key.primary(p.uuid),
          name: p.string,
          url: p.url.optional(),
          children: relation.many({ table: "j_child", by: "parent_id" }),
        },
      });

      const Child = store({
        db,
        table: "j_child",
        schema: {
          id: key.primary(p.uuid),
          parent_id: key.foreign(p.uuid),
          url: p.url.optional(),
          parent: relation.one({
            table: "j_parent", by: "parent_id", reverse: true,
          }),
        },
      });

      await Parent.create();
      await Child.create();

      try {
        const p0 = await Parent.insert({
          name: "P0",
          url: new URL("https://example.com/parent"),
        });

        await Child.insert({
          parent_id: p0.id,
          url: new URL("https://example.com/joined"),
        });

        // force joined path + projection that omits pk, but still must join
        const [got] = await Parent.find({
          where: { id: p0.id },
          select: ["url"],
          with: { children: Child },
        });

        assert(got).defined();

        // pk must not leak
        assert("id" in got).false();

        // base assertion (should fail if joined base isn't unbound/decoded)
        assert(got.url).type<URL>();
        assert(is.url(got.url)).true();
        assert(got.url!.href).equals("https://example.com/parent");

        // relation assertion (should fail if joined relation isn't
        // unbound/decoded)
        assert(is.array(got.children)).true();
        assert(got.children.length).equals(1);

        const c0 = got.children[0];
        assert(c0.url).type<URL>();
        assert(is.url(c0.url)).true();
        assert(c0.url!.href).equals("https://example.com/joined");
      } finally {
        await Child.drop();
        await Parent.drop();
      }
    });

  $rel("find: limit applies to parent rows, not joined rows", async assert => {
    const authors = await Author.find({
      limit: 2,
      sort: { name: "asc" },
      with: { articles: Article },
    });

    assert(authors.length).equals(2);
  });

  for (const c of BAD_WHERE) {
    bad_where(c.label, () => ({ base: c.base, with: c.with }), c.expected);
  }

  for (const c of BAD_SELECT) {
    bad_select(c.label, () => ({ base: c.base, with: c.with }), c.expected);
  }

  for (const c of BAD_SORT) {
    bad_sort(c.label, () => ({ base: c.base, with: c.with }), c.expected);
  }

  for (const c of BAD_WHERE_COLUMN) {
    bad_where(c.label, () => ({ base: c.base, with: c.with }), c.expected);
  }

  // introspect: returns null for non-existent table
  test.case("schema: introspect non-existent", async assert => {
    assert(await db.schema.introspect("no_such_table")).null();
  });

  // UUID pk (User): wrong JS type
  $store("pk: get rejects non-string for uuid pk", User, async assert => {
    await throws(assert, Code.pk_invalid, () => User.get(123 as any));
  });

  $store("pk: has rejects non-string for uuid pk", User, async assert => {
    await throws(assert, Code.pk_invalid, () => User.has(123 as any));
  });

  $store("pk: delete rejects non-string for uuid pk", User, async assert => {
    await throws(assert, Code.pk_invalid, () => User.delete(123 as any));
  });

  $store("pk: update rejects non-string for uuid pk", User, async assert => {
    await throws(assert, Code.pk_invalid, () =>
      User.update(123 as any, { set: { name: "x" } }));
  });

  // UUID pk (User): valid JS type but malformed UUID
  $store("pk: get rejects malformed uuid", User, async assert => {
    await throws(assert, Code.pk_invalid, () => User.get("not-a-uuid"));
  });

  $store("pk: has rejects malformed uuid", User, async assert => {
    await throws(assert, Code.pk_invalid, () => User.has("not-a-uuid"));
  });

  $store("pk: delete rejects malformed uuid", User, async assert => {
    await throws(assert, Code.pk_invalid, () => User.delete("not-a-uuid"));
  });

  $store("pk: update rejects malformed uuid", User, async assert => {
    await throws(assert, Code.pk_invalid, () =>
      User.update("not-a-uuid" as any, { set: { name: "x" } }));
  });

  // Numeric pk (UserN u32): wrong JS type
  $store("pk: get rejects string for numeric pk", UserN, async assert => {
    await throws(assert, Code.pk_invalid, () => UserN.get("abc" as any));
  });

  $store("pk: has rejects string for numeric pk", UserN, async assert => {
    await throws(assert, Code.pk_invalid, () => UserN.has("abc" as any));
  });

  $store("pk: delete rejects string for numeric pk", UserN, async assert => {
    await throws(assert, Code.pk_invalid, () => UserN.delete("abc" as any));
  });

  $store("pk: update rejects string for numeric pk", UserN, async assert => {
    await throws(assert, Code.pk_invalid, () =>
      UserN.update("abc" as any, { set: { name: "x" } }));
  });

  // Numeric pk (UserN u32): negative value
  $store("pk: get rejects negative for unsigned pk", UserN, async assert => {
    await throws(assert, Code.pk_invalid, () => UserN.get(-1 as any));
  });

  // Bigint pk (UserB u128): wrong JS type
  $store("pk: get rejects string for bigint pk", UserB, async assert => {
    await throws(assert, Code.pk_invalid, () => UserB.get("abc" as any));
  });

  $store("pk: get rejects negative for unsigned bigint pk", UserB,
    async assert => {
      await throws(assert, Code.pk_invalid, () => UserB.get(-1n));
    });

  // introspect: returns correct types after create
  $store("schema: introspect after create", User, async assert => {
    // insert a record so MongoDB has something to sample
    await User.insert({ name: "test", age: 1, lastname: "test" });
    const types = await db.schema.introspect(User.table, User.pk);
    assert(types).not.null();
    if (!is.null(types)) {
      assert(types.id).includes("uuid");
      assert(types.name).includes("string");
      assert(types.age).includes("u8");
      assert(types.lastname).includes("string");
    }
  });

  // alter: add a field
  $store("schema: alter add", User, async assert => {
    await db.schema.alter("user", {
      add: { email: "string" }, drop: [], rename: [],
    });
    const MigratedUser = store({
      table: "user",
      db,
      schema: {
        id: key.primary(p.uuid),
        age: p.u8.optional(),
        lastname: p.string.optional(),
        name: p.string.default("Donald"),
        email: p.string.email(),
      },
    });
    await MigratedUser.insert({ name: "test", age: 1, email: "test@test.com" });
    const types = await db.schema.introspect("user");
    assert(types!.email).includes("string");
  });

  // alter: drop a field
  $store("schema: alter drop", User, async assert => {
    await db.schema.alter("user", { add: {}, drop: ["lastname"], rename: [] });
    const types = await db.schema.introspect("user");
    assert(types!.lastname).undefined();
  });

  // alter: rename a field
  $store("schema: alter rename", User, async assert => {
    await db.schema.alter("user", {
      add: {}, drop: [], rename: [["lastname", "surname"]],
    });
    const MigratedUser = store({
      table: "user",
      db,
      schema: {
        id: key.primary(p.uuid),
        age: p.u8.optional(),
        surname: p.string.optional(),
        name: p.string.default("Donald"),
      },
    });
    await MigratedUser.insert({ name: "Donald", surname: "Adams" });
    const types = await db.schema.introspect("user");
    assert(types!.lastname).undefined();
    assert(types!.surname).includes("string");
  });

  // alter: combined add + drop
  $store("schema: alter add and drop", User, async assert => {
    await db.schema.alter("user", {
      add: { email: "string" }, drop: ["lastname"], rename: [],
    });
    const MigratedUser = store({
      table: "user",
      db,
      schema: {
        id: key.primary(p.uuid),
        age: p.u8.optional(),
        name: p.string.default("Donald"),
        email: p.string.email(),
      },
    });
    await MigratedUser.insert({ name: "Donald", email: "test@test.com" });
    const types = await db.schema.introspect("user");
    assert(types!.email).includes("string");
    assert(types!.lastname).undefined();
  });

  const UUIDTest = store({
    table: "uuid_test",
    db,
    schema: {
      id: key.primary(p.uuid),
      uuid: p.uuid,
      uuid_v4: p.uuid.v4(),
      uuid_v7: p.uuid.v7(),
    },
  });

  $store("uuid: round-trips uuid column", UUIDTest, async assert => {
    const uuid = "4d0996db-bda9-4f95-ad7c-7075b10d4ba6"; // any valid uuid
    const uuid_v4 = "7c9e6679-7425-40de-944b-e07fc1f90ae7"; // distinct v4
    const uuid_v7 = "01932b6e-5a2f-7e4f-9a3b-4f6d2c8b1a0e"; // v7

    const row = await UUIDTest.insert({ uuid, uuid_v4, uuid_v7 });

    assert(row.uuid).equals(uuid).type<string>();
    assert(row.uuid_v4).equals(uuid_v4).type<string>();
    assert(row.uuid_v7).equals(uuid_v7).type<string>();

    const fetched = await UUIDTest.get(row.id);
    assert(fetched.uuid).equals(uuid);
    assert(fetched.uuid_v4).equals(uuid_v4);
    assert(fetched.uuid_v7).equals(uuid_v7);
  });

  const uuid_keys = [{
    store: store({
      table: "uuid_key",
      db,
      schema: { id: key.primary(p.uuid), name: p.string },
    }),
    version: 7,
    supplied: "01932b6e-5a2f-7e4f-9a3b-4f6d2c8b1a0e",
  }, {
    store: store({
      table: "uuid_v4_key",
      db,
      schema: { id: key.primary(p.uuid.v4()), name: p.string },
    }),
    version: 4,
    supplied: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  }, {
    store: store({
      table: "uuid_v7_key",
      db,
      schema: { id: key.primary(p.uuid.v7()), name: p.string },
    }),
    version: 7,
    supplied: "01932b6e-5a2f-7e4f-9a3b-4f6d2c8b1a0e",
  }] as const;

  for (const entry of uuid_keys) {
    const label = entry.version === 4 ? "v4" : "v7";
    $store(`uuid: generates ${label} keys for ${entry.store.table}`,
      entry.store, async assert => {
        const single = await entry.store.insert({ name: "Single" });
        const records = [{ name: "First" }, { name: "Second" }];
        const before = structuredClone(records);
        const batch = await entry.store.insert(records);
        const generated = [single, ...batch];
        const pattern = new RegExp(
          `^[0-9a-f]{8}-[0-9a-f]{4}-${entry.version}[0-9a-f]{3}-` +
          "[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
        );

        assert(generated.every(record => pattern.test(record.id))).true();
        assert(new Set(generated.map(record => record.id)).size).equals(3);
        assert(batch.map(record => record.name)).equals(["First", "Second"]);
        assert(records).equals(before);

        const supplied = await entry.store.insert({
          id: entry.supplied,
          name: "Supplied",
        });
        assert(supplied.id).equals(entry.supplied);
      });
  }

  test.case("schema: alter non-existent throws", async assert => {
    await throws(assert, Code.table_not_found, () =>
      db.schema.alter("no_such_table", {
        add: { email: "string" }, drop: [], rename: [],
      }),
    );
  });

  $user("find: $in on string field", async assert => {
    const rows = await User.find({
      where: { name: { $in: ["Donald", "Ryan"] } },
      sort: { name: "asc" },
    });
    assert(rows.length).equals(2);
    assert(rows[0].name).equals("Donald");
    assert(rows[1].name).equals("Ryan");
  });

  $user("find: $in on number field", async assert => {
    const rows = await User.find({
      where: { age: { $in: [30, 40] } },
      sort: { age: "asc" },
    });
    assert(rows.length).equals(3);
    assert(rows.map(r => r.age)).equals([30, 40, 40]);
  });

  $user("find: $in on uuid field", async assert => {
    const [donald] = await User.find({ where: { name: "Donald" } });
    const [ryan] = await User.find({ where: { name: "Ryan" } });
    const rows = await User.find({
      where: { id: { $in: [donald.id, ryan.id] } },
      sort: { name: "asc" },
    });
    assert(rows.length).equals(2);
    assert(rows.map(r => r.name)).equals(["Donald", "Ryan"]);
  });

  $user("find: $in with single value", async assert => {
    const rows = await User.find({
      where: { name: { $in: ["Donald"] } },
    });
    assert(rows.length).equals(1);
    assert(rows[0].name).equals("Donald");
  });

  $user("find: $in with no matches returns empty", async assert => {
    const rows = await User.find({
      where: { name: { $in: ["Nobody", "Ghost"] } },
    });
    assert(rows.length).equals(0);
  });

  $user$("find: $in with empty array throws", async assert => {
    await throws(assert, Code.operator_empty_in, () => {
      return User.find({ where: { name: { $in: [] } } } as any);
    });
  });

  $user$("find: $in on boolean field throws", async assert => {
    await throws(assert, Code.operator_unknown, () => {
      return Type.find({ where: { boolean: { $in: [true, false] } } } as any);
    });
  });

  $user$("find: $in on blob field throws", async assert => {
    await throws(assert, Code.operator_unknown, () => {
      return Type.find({ where: { blob: { $in: [] } } } as any);
    });
  });

  $user("find: $in combined with other where criteria", async assert => {
    const rows = await User.find({
      where: {
        name: { $in: ["Donald", "Ryan", "Ben"] },
        age: { $lt: 40 },
      },
      sort: { name: "asc" },
    });
    assert(rows.length).equals(1);
    assert(rows[0].name).equals("Donald");
  });

  $user("find: offset skips records", async assert => {
    const all = await User.find({ sort: { name: "asc" } });
    const offset = await User.find({
      sort: { name: "asc" }, offset: 2, limit: all.length - 2,
    });
    assert(offset.length).equals(all.length - 2);
    assert(offset[0].name).equals(all[2].name);
  });

  $user("find: offset 0 is same as no offset", async assert => {
    const without = await User.find({ sort: { name: "asc" } });
    const with_zero = await User.find({
      sort: { name: "asc" }, offset: 0, limit: without.length,
    });
    assert(with_zero.length).equals(without.length);
    assert(with_zero.map(r => r.name)).equals(without.map(r => r.name));
  });

  $user("find: offset with limit", async assert => {
    const sort = { name: "asc" } as const;
    const all = await User.find({ sort });
    const page = await User.find({ sort, offset: 1, limit: 2 });
    assert(page.length).equals(2);
    assert(page[0].name).equals(all[1].name);
    assert(page[1].name).equals(all[2].name);
  });

  $user("find: offset beyond total returns empty", async assert => {
    const rows = await User.find({ offset: 100, limit: 10 });
    assert(rows.length).equals(0);
  });

  $user$("find: negative offset throws", async assert => {
    await throws(assert, Code.offset_invalid, () => {
      return User.find({ offset: -1 } as any);
    });
  });

  $user$("find: non-integer offset throws", async assert => {
    await throws(assert, Code.offset_invalid, () => {
      return User.find({ offset: 1.5 } as any);
    });
  });

  $user$("find: offset without limit throws", async assert => {
    await throws(assert, Code.offset_requires_limit, () => {
      return User.find({ offset: 1 } as any);
    });
  });
}

function apply(db: DB, table: string, migrations: MigrationEntry[]) {
  const facade = {
    config(path: string) {
      if (path === "migrations") return { db, table };
    },
  } as AppFacade;
  return production.apply(facade, migrations);
}

function status(db: DB, table: string, migrations: MigrationEntry[]) {
  const facade = {
    config(path: string) {
      if (path === "migrations") return { db, table };
    },
  } as AppFacade;
  return production.status(facade, migrations);
}

async function upgrade(db: DB, table: string, plan: UpgradePlan) {
  const root = await runtime.projectRoot();
  const file = root.join(`.primate-upgrade-${crypto.randomUUID()}.json`);
  await file.writeJSON(plan);
  try {
    await migration_upgrade.convert(file, plan, { db, table });
  } finally {
    await file.remove();
  }
}

const migration = {
  apply,
  beginUpgradeRecovery: migration_store.begin_upgrade_recovery,
  exclusive: migration_store.exclusive,
  status,
  upgrade,
};
const db_test = Object.assign(setup, { migration });

export default db_test;
