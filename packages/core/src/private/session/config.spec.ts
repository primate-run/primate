import MemoryDB from "#db/MemoryDB";
import type As from "#db/As";
import type { TransactionExecutor } from "#db/DB";
import transaction from "#db/transaction";
import session_module from "#session/module";
import schema from "#session/schema";
import session_response from "#session/response";
import SessionHandle from "#session/SessionHandle";
import storage from "#session/storage";
import create_store from "#store";
import k from "#store/key";
import type Store from "#store/Store";
import test from "@rcompat/test";
import type { Dict, MaybePromise } from "@rcompat/type";
import p from "pema";
import is from "@rcompat/is";

const new_store = (db: MemoryDB = new MemoryDB()) => create_store({
  table: "session",
  db,
  schema: {
    id: k.primary(p.uuid),
    session_id: p.uuid,
    foo: p.string.optional(),
    user: p.string.optional(),
    x: p.number.optional(),
    ok: p.boolean.optional(),
    a: p.number.optional(),
    b: p.number.optional(),
    v: p.number.optional(),
  },
});

class TransactionDB extends MemoryDB {
  override readonly capabilities = undefined;
  fail_commit = false;

  override transaction() {
    const snapshot = structuredClone(this.client);
    return transaction.start(this, () => ({
      executor: new Proxy(this, {
        get(target, key) {
          const value = Reflect.get(target, key, target);
          return is.function(value)
            ? (value as (...args: unknown[]) => unknown).bind(target)
            : value;
        },
      }) as unknown as TransactionExecutor,
      commit: () => {
        if (this.fail_commit) throw new Error("commit failed");
      },
      rollback: () => {
        for (const key of Object.keys(this.client)) delete this.client[key];
        Object.assign(this.client, snapshot);
      },
    }));
  }
}

class FailingDB extends MemoryDB {
  override create<O extends Dict>(_as: As, _record: Dict): MaybePromise<O> {
    throw new Error("database insert failed");
  }
}

class FailOnceDB extends MemoryDB {
  fail = true;

  override create<O extends Dict>(as: As, record: Dict): MaybePromise<O> {
    if (this.fail) {
      this.fail = false;
      throw new Error("database insert failed");
    }
    return super.create(as, record);
  }
}

class MultiHeaders {
  #map = new Map<string, string[]>();

  append(key: string, value: string) {
    const lowered = key.toLowerCase();
    const array = (this.#map.get(lowered) ?? []).concat(value);
    this.#map.set(lowered, array);
  }

  getAll(key: string) {
    return this.#map.get(key.toLowerCase()) ?? [];
  }
}

async function run(
  store: Store<any>,
  cookie: string | undefined,
  route: () => unknown | Promise<unknown>,
  options: RunOptions = {}) {
  const request = { cookies: { try: () => cookie } } as any;
  const module = session_module(config(store, options));
  if (is.defined(options.appSecure)) {
    await module.hooks.serve[0]({ secure: options.appSecure } as any);
  }
  try {
    const response = await module.hooks.handle[0](request,
      async () => {
        const result = { headers: new MultiHeaders() } as any;
        await route();
        return result;
      },
    ) as any;
    return session_response.finalize(request, response) as any;
  } catch (error) {
    if (options.errorResponse !== true) throw error;
    return session_response.finalize(request, {
      headers: new MultiHeaders(),
      status: 500,
    } as any) as any;
  }
}

function session<T>() {
  const h = storage().getStore() as SessionHandle<T> | undefined;
  if (is.undefined(h)) throw new Error("no session handle in ALS");
  return h;
}

function barrier(count: number) {
  let arrived = 0;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });

  return async () => {
    arrived++;
    if (arrived === count) release();
    await blocked;
  };
}

type RunOptions = {
  appSecure?: boolean;
  errorResponse?: boolean;
  maxAge?: number;
  secure?: boolean;
};

function config(store: Store<any>, options: RunOptions = {}): any {
  const { maxAge, secure } = options;
  return {
    store,
    cookie: {
      name: "sid",
      httpOnly: true,
      maxAge,
      path: "/",
      sameSite: "Lax" as const,
      ...(is.undefined(secure) ? {} : { secure }),
    },
  };
}

test.case("configuration accepts cookie maxAge", assert => {
  const parsed = schema.parse({ cookie: { maxAge: 60 } });
  assert(parsed.cookie.maxAge).equals(60);
});

test.case("configuration accepts explicit cookie secure", assert => {
  assert(schema.parse({ cookie: { secure: true } }).cookie.secure).equals(true);
  assert(schema.parse({ cookie: { secure: false } }).cookie.secure)
    .equals(false);
});

test.case("session cookies attach to immutable redirect responses", assert => {
  const request = {} as any;
  session_response.register(request, response => {
    response.headers.append("set-cookie", "sid=committed");
  });
  const result = session_response.finalize(request,
    Response.redirect("https://example.test/next"));
  assert(result.status).equals(302);
  assert(result.headers.get("location")).equals("https://example.test/next");
  assert(result.headers.get("set-cookie")).equals("sid=committed");
});

test.case("default store persists JSON session data", async assert => {
  type DefaultData = {
    name: string;
    count?: number;
    nested?: { active: boolean };
  };
  const default_store = schema.parse({}).store;

  const created = await run(default_store, undefined, async () => {
    const s = session<DefaultData>();
    await s.create({ name: "Ada", nested: { active: true } });
    assert(await s.get()).equals({ name: "Ada", nested: { active: true } });
  });
  const cookie = created.headers.getAll("set-cookie")[0]!;
  const session_id = cookie.split(";")[0]!.split("=")[1]!;

  await run(default_store, session_id, async () => {
    const s = session<DefaultData>();
    assert(await s.get()).equals({ name: "Ada", nested: { active: true } });
    await s.set({ name: "Grace", count: 2 });
  });

  await run(default_store, session_id, async () => {
    assert(await session().get()).equals({ name: "Grace", count: 2 });
  });
});

test.case("default store rejects non-JSON session data", async assert => {
  const default_store = schema.parse({}).store;
  let cause: unknown;

  try {
    await run(default_store, undefined, async () => {
      await session<{ created: Date }>().create({ created: new Date() });
    });
  } catch (error) {
    cause = error;
  }

  assert(is.error(cause)).true();
  assert((await default_store.find()).length).equals(0);
});

test.case("failed session insert does not stage a cookie", async assert => {
  const store = new_store();
  const response = await run(store, undefined, async () => {
    await session().create({ foo: 42 });
  }, { errorResponse: true });

  assert(response.status).equals(500);
  assert(response.headers.getAll("set-cookie")).equals([]);
  assert(await store.count()).equals(0);
});

test.case("database write failure does not stage a cookie", async assert => {
  const store = new_store(new FailingDB());
  const response = await run(store, undefined, async () => {
    await session().create({ foo: "Ada" });
  }, { errorResponse: true });

  assert(response.status).equals(500);
  assert(response.headers.getAll("set-cookie")).equals([]);
  assert(await store.count()).equals(0);
});

test.case("concurrent creates on one handle keep a single persisted ID",
  async assert => {
    const store = schema.parse({}).store;
    const handle = new SessionHandle<Dict>(
      undefined, store, schema.default_data, true,
    );
    await Promise.all([
      handle.create({ user: "A" }),
      handle.create({ user: "B" }),
    ]);

    const rows = await store.find();
    assert(rows.length).equals(1);
    assert(handle.id).equals(rows[0].session_id);
    assert(await handle.get()).equals({ user: "A" });
  });

test.case("concurrent creates emit one cookie for the persisted row",
  async assert => {
    const store = new_store();
    let id: string | undefined;
    const response = await run(store, undefined, async () => {
      const handle = session<Dict>();
      await Promise.all([
        handle.create({ foo: "A" }),
        handle.create({ foo: "B" }),
      ]);
      id = handle.id;
    });

    const rows = await store.find();
    assert(rows.length).equals(1);
    assert(rows[0].session_id).equals(id);
    const cookies = response.headers.getAll("set-cookie");
    assert(cookies.length).equals(1);
    assert(cookies[0].startsWith(`sid=${id};`)).true();
  });

test.case("concurrent lifecycle writes restore the ID on rollback",
  async assert => {
    const db = new TransactionDB();
    const store = new_store(db);
    const response = await run(store, undefined, async () => {
      const handle = session<Dict>();
      {
        await using _tx = await db.transaction();
        await Promise.all([
          handle.create({ foo: "A" }),
          handle.create({ foo: "B" }),
        ]);
        assert(handle.exists).true();
      }
      assert(handle.id).equals(undefined);
      assert(await handle.try()).equals(undefined);
    });
    assert(response.headers.getAll("set-cookie")).equals([]);
    assert(db.client.session?.length ?? 0).equals(0);
  });

test.case("failed concurrent create leaves no ID and allows retry",
  async assert => {
    const store = new_store(new FailOnceDB());
    const handle = new SessionHandle<Dict>(
      undefined, store, p.omit(store.schema, "id", "session_id"), false,
    );
    const first = handle.create({ foo: "A" });
    const second = handle.create({ foo: "B" });
    const outcomes = await Promise.allSettled([first, second]);
    assert(outcomes.map(result => result.status))
      .equals(["rejected", "fulfilled"]);
    const rows = await store.find();
    assert(rows.length).equals(1);
    assert(handle.id).equals(rows[0].session_id);
    assert(await handle.get()).equals({ foo: "B" });
  });

test.case("types", async assert => {
  type X = { foo: string };

  const store = new_store();
  const session_id = crypto.randomUUID();
  await store.insert({ session_id, foo: "bar" });

  await run(store, session_id, async () => {
    const s = session<X>();
    assert(await s.get()).type<Readonly<X>>().equals({ foo: "bar" });
  });
});

test.case("base / no changes -> noop", async assert => {
  const store = new_store();

  const response = await run(store, undefined, () => { });
  assert(response.headers.getAll("set-cookie").length).equals(0);
});

test.case("no base, try() -> undefined", async assert => {
  type X = { u: string };
  const store = new_store();

  const response = await run(store, undefined, async () => {
    const s = session<X>();
    // with no incoming cookie or create(), try() should be undefined
    assert(await s.try()).type<Readonly<X>>().equals(undefined);
  });

  // still no cookie emitted
  assert(response.headers.getAll("set-cookie").length).equals(0);
});

test.case("no base, create -> set cookie", async assert => {
  type X = { user: string };
  const store = new_store();

  const response = await run(store, undefined, async () => {
    const s = session<X>();
    await s.create({ user: "u1" });
    assert(await s.get()).type<Readonly<X>>().equals({ user: "u1" });
  });

  const cookies = response.headers.getAll("set-cookie");
  assert(cookies.length).equals(1);
  const session_id = cookies[0].split(";")[0].split("=")[1];
  assert(is.string(session_id) && session_id.length > 0).true();
  assert((await store.find({ where: { session_id } }))[0]!.user).equals("u1");
  assert(cookies[0].includes("Max-Age=")).false();
});

test.case("cookie maxAge creates a persistent session", async assert => {
  const store = new_store();

  const response = await run(store, undefined, async () => {
    await session().create({ user: "u1" });
  }, { maxAge: 60 * 60 * 24 * 30 });

  const [cookie] = response.headers.getAll("set-cookie");
  assert(cookie.includes("Max-Age=2592000")).true();
  assert(cookie.includes("Path=/")).true();
  assert(cookie.includes("SameSite=Lax")).true();
  assert(cookie.includes("HttpOnly")).true();
});

test.case("base, no final -> destroy, clear cookie", async assert => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  const { id } = await store.insert({ x: 1, session_id });

  const response = await run(store, session_id, async () => {
    await session().destroy();
  });

  assert(await store.try(id)).equals(undefined);
  const cookies = response.headers.getAll("set-cookie");
  assert(cookies.length).equals(1);
  assert(cookies[0].startsWith("sid=")).true();
  const c = cookies[0];
  // attributes from app config
  assert(c.includes("Path=/")).true();
  assert(/(?:^|; )SameSite=Lax(?:;|$)/.test(c)).true();
  assert(/(?:^|; )HttpOnly(?:;|$)/.test(c)).true();

});

test.case("concurrent destroy is idempotent", async assert => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  const { id } = await store.insert({ x: 1, session_id });
  const wait = barrier(2);

  const destroy = () => run(store, session_id, async () => {
    await session().destroy();
    await wait();
  });
  const responses = await Promise.all([destroy(), destroy()]);

  assert(await store.try(id)).equals(undefined);
  for (const response of responses) {
    const cookies = response.headers.getAll("set-cookie");
    assert(cookies.length).equals(1);
    assert(cookies[0].includes("Max-Age=0")).true();
  }
});

test.case("cookie secure overrides the app default", async assert => {
  const insecure_store = new_store();
  const secure_response = await run(insecure_store, undefined, async () => {
    await session().create({ user: "u1" });
  }, { appSecure: false, secure: true });
  const [secure_cookie] = secure_response.headers.getAll("set-cookie");
  assert(secure_cookie.includes("Secure")).true();

  const secure_store = new_store();
  const insecure_response = await run(secure_store, undefined, async () => {
    await session().create({ user: "u1" });
  }, { appSecure: true, secure: false });
  const [insecure_cookie] = insecure_response.headers.getAll("set-cookie");
  assert(insecure_cookie.includes("Secure")).false();
});

test.case("cookie secure defaults to the app", async assert => {
  const store = new_store();
  const response = await run(store, undefined, async () => {
    await session().create({ user: "u1" });
  }, { appSecure: true });
  const [value] = response.headers.getAll("set-cookie");
  assert(value.includes("Secure")).true();
});

test.case("destroy clearing cookie uses explicit secure", async assert => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  await store.insert({ x: 1, session_id });

  const response = await run(store, session_id, async () => {
    await session().destroy();
  }, { appSecure: false, secure: true });
  const [value] = response.headers.getAll("set-cookie");
  assert(value.includes("Max-Age=0")).true();
  assert(value.includes("Secure")).true();
});

test.case("base, same id, unchanged -> noop", async assert => {
  type X = { ok: boolean };
  const store = new_store();
  const session_id = crypto.randomUUID();
  const { id } = await store.insert({ ok: true, session_id });

  const response = await run(store, session_id, async () => {
    const s = session<X>();
    // read-only
    assert(await s.try()).type<Readonly<X>>().equals({ ok: true });
  });

  assert((await store.get(id)).ok).equals(true);
  assert(response.headers.getAll("set-cookie").length).equals(0);
});

test.case("base, same id, changed -> replace, keep cookie", async assert => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  const { id } = await store.insert({ a: 1, session_id });

  const response = await run(store, session_id, async () => {
    await session().set({ b: 2 });
  });

  assert((await store.get(id)).b).equals(2);
  assert(response.headers.getAll("set-cookie").length).equals(0);
});

test.case("base, rotation -> destroy, create, set cookie", async assert => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  const { id } = await store.insert({ v: 1, session_id });

  const response = await run(store, session_id, async () => {
    const s = session();
    await s.destroy();
    await s.create({ v: 2 });
  });

  assert(await store.try(id)).equals(undefined);
  const cookies = response.headers.getAll("set-cookie");
  assert(cookies.length).equals(1);
  const new_id = cookies[0].split(";")[0].split("=")[1];
  assert((await store.find({ where: { session_id: new_id } }))[0].v).equals(2);
});

test.case("concurrent rotation tolerates a missing old session", async (
  assert,
) => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  const { id } = await store.insert({ v: 1, session_id });
  const wait = barrier(2);

  const rotate = (v: number) => run(store, session_id, async () => {
    const s = session();
    await s.destroy();
    await s.create({ v });
    await wait();
  });
  const responses = await Promise.all([rotate(2), rotate(3)]);

  assert(await store.try(id)).equals(undefined);
  for (const response of responses) {
    const [value] = response.headers.getAll("set-cookie");
    const next_id = value.split(";")[0].split("=")[1];
    assert((await store.find({ where: { session_id: next_id } })).length)
      .equals(1);
  }
});

test.case("session creation and cookie roll back with its Store transaction",
  async assert => {
    const db = new TransactionDB();
    const store = new_store(db);
    let created = "";

    const response = await run(store, undefined, async () => {
      const s = session<{ user: string }>();
      {
        await using _tx = await db.transaction();
        await s.create({ user: "Ada" });
        created = s.id!;
        assert(await s.get()).equals({ user: "Ada" });
      }
      assert(s.id).equals(undefined);
      assert(await s.try()).equals(undefined);
    });

    assert(response.headers.getAll("set-cookie")).equals([]);
    assert(db.client.session?.some(row => row.session_id === created) ?? false)
      .false();
  });

test.case("committed creation persists and attaches one cookie",
  async assert => {
    const db = new TransactionDB();
    const store = new_store(db);
    const response = await run(store, undefined, async () => {
      const s = session<{ user: string }>();
      {
        await using tx = await db.transaction();
        await s.create({ user: "Ada" });
        await s.set({ user: "Grace" });
        assert(await s.get()).equals({ user: "Grace" });
        await tx.commit();
      }
    });

    const [cookie] = response.headers.getAll("set-cookie");
    const id = cookie.split(";")[0].split("=")[1];
    assert(db.client.session?.find(row => row.session_id === id)?.user)
      .equals("Grace");
  });

test.case("rolled-back creation does not emit a cookie on error response",
  async assert => {
    const db = new TransactionDB();
    const store = new_store(db);
    const response = await run(store, undefined, async () => {
      await using _tx = await db.transaction();
      await session().create({ foo: "bar" });
      throw new Error("route failed");
    }, { errorResponse: true });

    assert(response.status).equals(500);
    assert(response.headers.getAll("set-cookie")).equals([]);
    assert(db.client.session?.length ?? 0).equals(0);
  });

test.case("committed creation retains its cookie after a route error",
  async assert => {
    const db = new TransactionDB();
    const store = new_store(db);
    const response = await run(store, undefined, async () => {
      {
        await using tx = await db.transaction();
        await session().create({ foo: "bar" });
        await tx.commit();
      }
      throw new Error("route failed after commit");
    }, { errorResponse: true });

    assert(response.status).equals(500);
    assert(response.headers.getAll("set-cookie").length).equals(1);
    assert(db.client.session?.length ?? 0).equals(1);
  });

test.case("rolled-back replacement restores the incoming session cookie",
  async assert => {
    const db = new TransactionDB();
    const store = new_store(db);
    const incoming = crypto.randomUUID();
    await store.insert({ session_id: incoming, user: "Ada" });

    const response = await run(store, incoming, async () => {
      const s = session<{ user: string }>();
      {
        await using _tx = await db.transaction();
        await s.destroy();
        await s.create({ user: "Grace" });
        assert(await s.get()).equals({ user: "Grace" });
      }
      assert(s.id).equals(incoming);
      assert(await s.get()).equals({ user: "Ada" });
    });

    assert(response.headers.getAll("set-cookie")).equals([]);
    assert(db.client.session?.length).equals(1);
  });

test.case("rolled-back update and destruction restore database reads",
  async assert => {
    const db = new TransactionDB();
    const store = new_store(db);
    const incoming = crypto.randomUUID();
    await store.insert({ session_id: incoming, user: "Ada" });

    const response = await run(store, incoming, async () => {
      const s = session<{ user: string }>();
      {
        await using _tx = await db.transaction();
        await s.set({ user: "Grace" });
        assert(await s.get()).equals({ user: "Grace" });
        await s.destroy();
        assert(await s.try()).equals(undefined);
      }
      assert(s.id).equals(incoming);
      assert(await s.get()).equals({ user: "Ada" });
    });

    assert(response.headers.getAll("set-cookie")).equals([]);
    assert(db.client.session?.[0].user).equals("Ada");
  });

test.case("create then destroy in one transaction emits no cookie",
  async assert => {
    const db = new TransactionDB();
    const store = new_store(db);
    const response = await run(store, undefined, async () => {
      await using tx = await db.transaction();
      const s = session();
      await s.create({ user: "Ada" });
      await s.destroy();
      await tx.commit();
    });

    assert(response.headers.getAll("set-cookie")).equals([]);
    assert(db.client.session?.length ?? 0).equals(0);
  });

test.case("failed commit rolls back creation and suppresses cookie",
  async assert => {
    const db = new TransactionDB();
    db.fail_commit = true;
    const store = new_store(db);
    const response = await run(store, undefined, async () => {
      await using tx = await db.transaction();
      await session().create({ user: "Ada" });
      await tx.commit();
    }, { errorResponse: true });

    assert(response.status).equals(500);
    assert(response.headers.getAll("set-cookie")).equals([]);
    assert(db.client.session?.length ?? 0).equals(0);
  });
