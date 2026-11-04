import db_storage from "#db/storage";
import type { TransactionState } from "#db/storage";
import transaction from "#db/transaction";
import type Store from "#store/Store";
import is from "@rcompat/is";
import type { Dict, Schema, UnknownFunction } from "@rcompat/type";
import type { StoreSchema } from "pema";

type RecordData = Dict & {
  id: string | number | bigint;
  session_id: string;
};

export default class SessionHandle<Data> {
  #id?: string;
  readonly #store: Store<StoreSchema>;
  readonly #schema: Schema<Data>;
  readonly #default: boolean;
  readonly #observed = new WeakSet<TransactionState>();
  readonly #pending = new Set<TransactionState>();
  #operations: Promise<void> = Promise.resolve();

  constructor(
    id: string | undefined,
    store: Store<StoreSchema>,
    schema: Schema<Data>,
    default_store: boolean,
  ) {
    this.#id = id;
    this.#store = store;
    this.#schema = schema;
    this.#default = default_store;
  }

  get id() {
    return this.#id;
  }

  get exists() {
    return is.defined(this.#id);
  }

  get pending() {
    return this.#pending.size > 0;
  }

  #watch(previous: string | undefined) {
    const state = db_storage.getStore()?.get(this.#store.db);
    if (is.undefined(state) || this.#observed.has(state)) return;
    transaction.observe(this.#store.db, outcome => {
      this.#pending.delete(state);
      if (outcome !== "committed") this.#id = previous;
    });
    this.#observed.add(state);
    this.#pending.add(state);
  }

  #write(operation: () => Promise<void>): Promise<void> {
    const result = this.#operations.then(operation);
    // A failed write must not prevent the next operation from retrying.
    this.#operations = result.then(() => {}, () => {});
    return result;
  }

  async #row() {
    if (is.undefined(this.#id)) return undefined;
    const row = await this.#store.first({ where: { session_id: this.#id } });
    return row as unknown as RecordData | undefined;
  }

  #data(row: RecordData): Readonly<Data> {
    const { id: _id, session_id: _sid, ...rest } = row;
    return this.#default
      ? this.#schema.parse(row.data)
      : this.#schema.parse(rest);
  }

  async get(): Promise<Readonly<Data>> {
    const data = await this.try();
    if (is.undefined(data)) throw new Error("session does not exist");
    return data;
  }

  async try(): Promise<Readonly<Data> | undefined> {
    await this.#operations;
    const row = await this.#row();
    return is.undefined(row) ? undefined : this.#data(row);
  }

  create(initial?: Data): Promise<void> {
    return this.#write(async () => {
      if (is.defined(await this.#row())) return;
      const parsed = this.#schema.parse(initial ?? {});
      const id = crypto.randomUUID();
      await this.#store.insert(this.#default
        ? { session_id: id, data: parsed }
        : { session_id: id, ...parsed });
      this.#watch(this.#id);
      this.#id = id;
    });
  }

  set(next: ((previous: Readonly<Data>) => Data) | Data): Promise<void> {
    return this.#write(async () => {
      const row = await this.#row();
      if (is.undefined(row)) {
        throw new Error("cannot set() on non-existent session");
      }
      const candidate = is.function(next)
        ? (next as UnknownFunction)(this.#data(row))
        : next;
      const parsed = this.#schema.parse(candidate);
      await this.#store.update(row.id, {
        set: this.#default ? { data: parsed } : parsed as Dict,
      });
    });
  }

  destroy(): Promise<void> {
    return this.#write(async () => {
      if (is.undefined(this.#id)) return;
      const previous = this.#id;
      await this.#store.delete({ where: { session_id: previous } });
      this.#watch(previous);
      this.#id = undefined;
    });
  }
}
