import MemoryDB from "#db/MemoryDB";
import store from "#store";
import Store from "#store/Store";
import key from "#store/key";
import p from "pema";

const default_stores = new WeakSet<Store<any>>();
const default_data = p.json(p.dict(p.json()));

function default_store() {
  const value = store({
    schema: {
      id: key.primary(p.uuid),
      session_id: p.uuid,
      data: default_data.default({}),
    },
    db: new MemoryDB(),
    table: "session",
  }) as Store<any>;
  default_stores.add(value);
  return value;
}

function is_default_store(value: Store<any>) {
  return default_stores.has(value);
}

const schema = Object.assign(p({
  cookie: {
    httpOnly: p.boolean.default(true),
    maxAge: p.u32.optional(),
    name: p.string.default("session_id"),
    path: p.string.startsWith("/").default("/"),
    sameSite: p.union("Strict", "Lax", "None").default("Lax"),
    secure: p.boolean.optional(),
  },
  store: p.constructor(Store).default(default_store),
}), { default_data, is_default_store });

export default schema;
