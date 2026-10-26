import MemoryDB from "#db/MemoryDB";
import session_module from "#session/module";
import schema from "#session/schema";
import type SessionHandle from "#session/SessionHandle";
import storage from "#session/storage";
import create_store from "#store";
import k from "#store/key";
import type Store from "#store/Store";
import test from "@rcompat/test";
import p from "pema";
import is from "@rcompat/is";

const new_store = () => create_store({
  table: "session",
  db: new MemoryDB(),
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
  return await module.hooks.handle[0](request,
    async () => {
      const response = { headers: new MultiHeaders() } as any;
      await route();
      return response;
    },
  ) as any;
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

test.case("default store persists JSON session data", async assert => {
  type DefaultData = {
    name: string;
    count?: number;
    nested?: { active: boolean };
  };
  const default_store = schema.parse({}).store;

  const created = await run(default_store, undefined, () => {
    const s = session<DefaultData>();
    s.create({ name: "Ada", nested: { active: true } });
    assert(s.get()).equals({ name: "Ada", nested: { active: true } });
  });
  const cookie = created.headers.getAll("set-cookie")[0]!;
  const session_id = cookie.split(";")[0]!.split("=")[1]!;

  await run(default_store, session_id, () => {
    const s = session<DefaultData>();
    assert(s.get()).equals({ name: "Ada", nested: { active: true } });
    s.set({ name: "Grace", count: 2 });
  });

  await run(default_store, session_id, () => {
    assert(session().get()).equals({ name: "Grace", count: 2 });
  });
});

test.case("default store rejects non-JSON session data", async assert => {
  const default_store = schema.parse({}).store;
  let cause: unknown;

  try {
    await run(default_store, undefined, () => {
      session<{ created: Date }>().create({ created: new Date() });
    });
  } catch (error) {
    cause = error;
  }

  assert(is.error(cause)).true();
  assert((await default_store.find()).length).equals(0);
});

test.case("types", async assert => {
  type X = { foo: string };

  const store = new_store();
  const session_id = crypto.randomUUID();
  await store.insert({ session_id, foo: "bar" });

  await run(store, session_id, () => {
    const s = session<X>();
    assert(s.get()).type<Readonly<X>>().equals({ foo: "bar" });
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

  const response = await run(store, undefined, () => {
    const s = session<X>();
    // with no incoming cookie or create(), try() should be undefined
    assert(s.try()).type<Readonly<X>>().equals(undefined);
  });

  // still no cookie emitted
  assert(response.headers.getAll("set-cookie").length).equals(0);
});

test.case("no base, create -> set cookie", async assert => {
  type X = { user: string };
  const store = new_store();

  const response = await run(store, undefined, () => {
    const s = session<X>();
    s.create({ user: "u1" });
    assert(s.get()).type<Readonly<X>>().equals({ user: "u1" });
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

  const response = await run(store, undefined, () => {
    session().create({ user: "u1" });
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

  const response = await run(store, session_id, () => {
    session().destroy();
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
    session().destroy();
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
  const secure_response = await run(insecure_store, undefined, () => {
    session().create({ user: "u1" });
  }, { appSecure: false, secure: true });
  const [secure_cookie] = secure_response.headers.getAll("set-cookie");
  assert(secure_cookie.includes("Secure")).true();

  const secure_store = new_store();
  const insecure_response = await run(secure_store, undefined, () => {
    session().create({ user: "u1" });
  }, { appSecure: true, secure: false });
  const [insecure_cookie] = insecure_response.headers.getAll("set-cookie");
  assert(insecure_cookie.includes("Secure")).false();
});

test.case("cookie secure defaults to the app", async assert => {
  const store = new_store();
  const response = await run(store, undefined, () => {
    session().create({ user: "u1" });
  }, { appSecure: true });
  const [value] = response.headers.getAll("set-cookie");
  assert(value.includes("Secure")).true();
});

test.case("destroy clearing cookie uses explicit secure", async assert => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  await store.insert({ x: 1, session_id });

  const response = await run(store, session_id, () => {
    session().destroy();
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

  const response = await run(store, session_id, () => {
    const s = session<X>();
    // read-only
    assert(s.try()).type<Readonly<X>>().equals({ ok: true });
  });

  assert((await store.get(id)).ok).equals(true);
  assert(response.headers.getAll("set-cookie").length).equals(0);
});

test.case("base, same id, changed -> replace, keep cookie", async assert => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  const { id } = await store.insert({ a: 1, session_id });

  const response = await run(store, session_id, () => {
    session().set({ b: 2 });
  });

  assert((await store.get(id)).b).equals(2);
  assert(response.headers.getAll("set-cookie").length).equals(0);
});

test.case("base, rotation -> destroy, create, set cookie", async assert => {
  const store = new_store();
  const session_id = crypto.randomUUID();
  const { id } = await store.insert({ v: 1, session_id });

  const response = await run(store, session_id, () => {
    const s = session();
    s.destroy();
    s.create({ v: 2 });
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
    s.destroy();
    s.create({ v });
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
