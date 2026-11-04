import typemap from "#typemap";
import type {
    As, DataDict, ForkableDB, ForkOptions, PK, PoolOptions,
    Schema, Sort, With,
} from "@primate/core/db";
import base from "@primate/core/db";
import E from "@primate/core/db/errors";
import assert from "@rcompat/assert";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";
import { MongoClient } from "mongodb";
import type { DataKey } from "pema";
import p from "pema";

type FieldRow = { name: string; type: string };

const pool_schema = p({
  max: p.uint.min(1).max(65_535).optional(),
  connectTimeout: p.uint.min(1).max(2_147_483_647).optional(),
  idleTimeout: p.uint.max(2_147_483_647).optional(),
});

const schema = p({
  host: p.string.default("localhost"),
  port: p.uint.port().default(27017),
  database: p.string,
  username: p.string.optional(),
  password: p.string.optional(),
  pool: pool_schema.optional(),
});

const fork_schema = p({
  pool: pool_schema.optional(),
});

export type MongoDBConfig = {
  host?: string;
  port?: number;
  database: string;
  username?: string;
  password?: string;
  pool?: PoolOptions;
};

type ParsedConfig = ReturnType<typeof schema.parse>;

function create_client(config: ParsedConfig) {
  const uri = new URL(
    `mongodb://${config.host}:${config.port}/${config.database}`,
  );
  uri.searchParams.set("directConnection", "true");

  if (is.defined(config.username)) {
    uri.username = config.username;
    uri.password = config.password ?? "";
    uri.searchParams.set("authSource", config.database);
  }

  return new MongoClient(uri.toString(), {
    ...is.defined(config.pool?.max) ? { maxPoolSize: config.pool.max } : {},
    ...is.defined(config.pool?.connectTimeout)
      ? { connectTimeoutMS: config.pool.connectTimeout }
      : {},
    ...is.defined(config.pool?.idleTimeout)
      ? { maxIdleTimeMS: config.pool.idleTimeout }
      : {},
  });
}

function get_limit(limit?: number) {
  return limit ?? 0;  // 0 = no limit
}

function get_sort(sort?: Sort) {
  if (is.undefined(sort)) return undefined;
  const entries = Object.entries(sort);
  if (entries.length === 0) return undefined;

  const out: Dict<1 | -1> = {};
  for (const [k, dir] of entries) {
    out[k] = dir.toLowerCase() === "desc" ? -1 : 1;
  }
  return out;
}

function get_projection(pk: PK, fields?: string[]) {
  if (is.undefined(fields) || fields.length === 0) return undefined;

  const out: Dict<0 | 1> = {};
  const has_pk = !is.null(pk) && fields.includes(pk);

  // MongoDB always includes _id unless explicitly excluded
  if (!has_pk) out._id = 0;

  for (const field of fields) {
    const key = field === pk ? "_id" : field;
    out[key] = 1;
  }

  return out;
}

async function bind_value(key: DataKey, value: unknown) {
  if (is.null(value)) return null;
  return await typemap[key].bind(value as never);
}

function unbind_value(key: DataKey, value: unknown) {
  return typemap[key].unbind(value as never);
}

function to_mongo_pk(field: string, pk: PK) {
  return field === pk ? "_id" : field;
}

async function bind(as: As, object: DataDict): Promise<Dict> {
  const pk = as.pk;
  const out: Dict = {};

  for (const [field, value] of Object.entries(object)) {
    const mongo_field = to_mongo_pk(field, pk);
    const datatype = as.types[field];

    if (is.null(value)) {
      out[mongo_field] = null;
      continue;
    }

    if (is.dict(value) && datatype !== "json") {
      const ops = Object.entries(value);
      if (ops.length === 0) throw E.operator_empty(field);

      for (const [op, op_value] of ops) {
        const existing = (out[mongo_field] ?? {}) as Dict;
        let next;

        switch (op) {
          case "$like":
            next = { $regex: like_to_regex(String(op_value)) };
            break;
          case "$ilike":
            next = { $regex: like_to_regex(String(op_value)), $options: "i" };
            break;
          case "$ne":
          case "$gt":
          case "$gte":
          case "$lt":
          case "$lte":
            next = { [op]: await bind_value(datatype, op_value) };
            break;
          case "$after":
            next = { $gt: await bind_value(datatype, op_value) };
            break;
          case "$before":
            next = { $lt: await bind_value(datatype, op_value) };
            break;
          case "$in": {
            const array = op_value as unknown[];
            const bound = await Promise.all(
              array.map(v => bind_value(datatype, v))
            );
            next = { $in: bound };
            break;
          }
          default:
            throw E.operator_unknown(field, op);
        }

        out[mongo_field] = { ...existing, ...next };
      }

      continue;
    }

    if (field === pk) {
      const type = as.types[pk];
      if (base.is_uuid_type(type)) {
        out._id = await bind_value(type, value);
      } else {
        out._id = value;
      }
      continue;
    }

    out[mongo_field] = await bind_value(datatype, value);
  }

  return out;
}

function like_to_regex(pattern: string) {
  return "^" + pattern
    .replace(/\\%/g, "<<PERCENT>>")
    .replace(/\\_/g, "<<UNDERSCORE>>")
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/%/g, ".*")
    .replace(/_/g, ".")
    .replace(/<<PERCENT>>/g, "%")
    .replace(/<<UNDERSCORE>>/g, "_") + "$";
}

function columns_to_types(row: FieldRow): DataKey[] {
  switch (row.type) {
    case "string": return ["string", "url", "time", "i128", "u128"];
    case "int": return ["i8", "u8", "i16", "u16", "i32", "u32"];
    case "long": return ["i64"];
    case "double": return ["f32", "f64"];
    case "bool": return ["boolean"];
    case "date": return ["datetime"];
    case "binData": return row.name === "_id" ? base.UUID_TYPES : ["blob"];
    case "decimal": return ["u64"];
    case "objectId": return ["string"];
    case "object": return ["json"];
    case "array": return ["json"];
    default: return [];
  }
}

export default class MongoDB implements ForkableDB<MongoClient, MongoDB> {
  static config: typeof schema.input;

  readonly capabilities = {
    transactions: { supported: false, name: "MongoDB" },
  } as const;

  #factory: () => Promise<MongoClient>;
  #database: string;
  #client?: MongoClient;
  #config: ParsedConfig;

  constructor(config: MongoDBConfig) {
    const parsed = schema.parse(config);
    const client = create_client(parsed);

    this.#config = parsed;
    this.#database = parsed.database;
    this.#factory = async () => {
      await client.connect();
      return client;
    };
  }

  async #collection(name: string) {
    this.#client ??= await this.#factory();
    return this.#client.db(this.#database).collection(name);
  }

  get client() {
    return this.#client!;
  }

  /** Creates a separate pool using the same endpoint and credentials. */
  fork(options: ForkOptions = {}) {
    const parsed = fork_schema.parse(options);
    return new MongoDB({
      ...this.#config,
      pool: { ...this.#config.pool, ...parsed.pool },
    });
  }

  async close() {
    const client = this.#client;
    this.#client = undefined;
    await client?.close();
  }

  transaction() {
    return base.transaction.unsupported("MongoDB");
  }

  get schema(): Schema {
    return {
      create: async collection => {
        const client = this.#client ??= await this.#factory();
        const db = client.db(this.#database);
        // ignore if already exists
        await db.createCollection(collection).catch(() => { });
        await db.createCollection("__primate_sequences").catch(() => { });
      },
      delete: async collection => {
        const client = this.#client ??= await this.#factory();
        const db = client.db(this.#database);

        // ignore if doesn't exist
        await db.dropCollection(collection).catch(() => { });
        await db.collection("__primate_keys").deleteOne({ _id: collection as any });
        const escaped = collection.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        await db.collection("__primate_sequences").deleteMany({
          _id: { $regex: `^${escaped}\\.` },
        } as any);
      },
      introspect: async (name, pk) => {
        const client = (this.#client ??= await this.#factory());
        const db = client.db(this.#database);
        const collections = await db.listCollections({ name }).toArray();
        if (collections.length === 0) return null;

        const collection = await this.#collection(name);

        const rows = await collection.aggregate<FieldRow>([
          { $limit: 1 },
          { $project: { fields: { $objectToArray: "$$ROOT" } } },
          { $unwind: "$fields" },
          { $project: { _id: 0, name: "$fields.k", type: { $type: "$fields.v" } } },
        ]).toArray();

        if (rows.length === 0) return {};

        const result: Dict<DataKey[]> = {};
        for (const row of rows) {
          if (is.defined(pk) && row.name === "_id") {
            if (!is.null(pk)) result[pk] = columns_to_types(row);
            continue;
          }
          result[row.name] = columns_to_types(row);
        }
        return result;
      },

      alter: async (name, diff) => {
        const client = this.#client ??= await this.#factory();
        const db = client.db(this.#database);
        const collections = await db.listCollections({ name }).toArray();
        if (collections.length === 0) throw E.table_not_found(name);

        const collection = await this.#collection(name);

        if (diff.rename.length > 0) {
          const $rename = Object.fromEntries(diff.rename);
          await collection.updateMany({}, { $rename });
          const counters = db.collection("__primate_sequences");
          for (const [from, to] of diff.rename) {
            const old_id = `${name}.${from}` as any;
            const next_id = `${name}.${to}` as any;
            const counter = await counters.findOne({ _id: old_id });
            if (!is.null(counter)) {
              await counters.insertOne({ ...counter, _id: next_id });
              await counters.deleteOne({ _id: old_id });
            }
          }
        }

        if (diff.drop.length > 0) {
          const $unset = Object.fromEntries(diff.drop.map(f => [f, ""]));
          await collection.updateMany({}, { $unset });
          await db.collection("__primate_sequences").deleteMany({
            _id: { $in: diff.drop.map(field => `${name}.${field}`) },
          } as any);
        }
      },
    };
  }

  #to_mongo_pk(field: string, pk: PK) {
    return field === pk ? "_id" : field;
  }

  #from_mongo_pk(field: string, pk: PK) {
    return field === "_id" && !is.null(pk) ? pk : field;
  }

  #unbind(as: As, doc: Dict): Dict {
    const pk = as.pk;
    const out: Dict = {};

    for (const [field, value] of Object.entries(doc)) {
      const user_field = this.#from_mongo_pk(field, pk);
      const datatype = as.types[user_field];

      if (is.nullish(value)) {
        continue;
      }

      if (field === "_id") {
        const type = as.types[user_field];
        out[user_field] = base.is_uuid_type(type)
          ? unbind_value(type, value)
          : value;
        continue;
      }

      out[user_field] = unbind_value(datatype, value);
    }

    return out;
  }

  async #generate_pk(as: As) {
    const pk = as.pk!;
    const type = as.types[pk];
    const collection = await this.#collection(as.table);

    if (base.is_uuid_type(type)) return base.generate_uuid(type);

    // for numeric types, find max and increment
    const pipeline = [{ $group: { _id: null, max: { $max: "$_id" } } }];
    const results = await collection.aggregate(pipeline).toArray();
    const max = results.length === 0 ? 0 : results[0].max ?? 0;

    if (base.BIGINT_STRING_TYPES.includes(type)) return BigInt(max) + 1n;

    return Number(max) + 1;
  }

  async #reserve_pks(as: As, count: number): Promise<number | bigint> {
    const collection = await this.#collection(as.table);
    const pipeline = [{ $group: { _id: null, max: { $max: "$_id" } } }];
    const results = await collection.aggregate(pipeline).toArray();
    const type = as.types[as.pk!];
    const bigint = base.BIGINT_STRING_TYPES.includes(type);
    const max = bigint
      ? BigInt(results[0]?.max ?? 0)
      : Number(results[0]?.max ?? 0);
    const counters = await this.#collection("__primate_keys");
    const id = as.table as any;
    await counters.updateOne(
      { _id: id },
      { $max: { value: max as any } },
      { upsert: true },
    );
    const reserved = await counters.findOneAndUpdate(
      { _id: id },
      { $inc: { value: (bigint ? BigInt(count) : count) as any } },
      { returnDocument: "before" },
    );
    const previous = reserved!.value as number | bigint;
    return bigint ? BigInt(previous) + 1n : Number(previous) + 1;
  }

  async sequence(as: As, records: readonly Dict[]): Promise<Dict[]> {
    if ((as.sequences?.length ?? 0) === 0) return records.map(r => ({ ...r }));
    await this.#collection(as.table);
    const session = this.#client!.startSession();
    let result: Dict[] = [];
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          await session.withTransaction(async () => {
            let prepared = records.map(record => ({ ...record }));
            const database = this.#client!.db(this.#database);
            const collection = database.collection(as.table);
            const counters = database.collection("__primate_sequences");
            for (const field of as.sequences!) {
              const id = `${as.table}.${field}` as any;
              let counter = await counters.findOne({ _id: id }, { session });
              if (is.null(counter)) {
                let high = 0n;
                const cursor = collection.find({}, {
                  projection: { [field]: 1 },
                  session,
                });
                for await (const document of cursor) {
                  const value = document[field];
                  if (is.nullish(value)) continue;
                  const candidate = BigInt(String(value));
                  if (candidate > high) high = candidate;
                }
                await counters.updateOne(
                  { _id: id },
                  { $setOnInsert: { value: high.toString() } },
                  { upsert: true, session },
                );
                counter = await counters.findOne({ _id: id }, { session });
              }
              const allocated = base.sequence(
                prepared,
                field,
                as.types[field],
                BigInt(String(counter!.value)),
              );
              if (allocated.exhausted) {
                throw E.sequence_exhausted(as.table, field);
              }
              await counters.updateOne(
                { _id: id },
                { $set: { value: allocated.high.toString() } },
                { session },
              );
              prepared = allocated.prepared;
            }
            result = prepared;
          });
          return result;
        } catch (error) {
          const duplicate = (error as { code?: number }).code === 11000;
          if (!duplicate || attempt === 4) throw error;
        }
      }
    } finally {
      await session.endSession();
    }
  }

  async create<O extends Dict>(as: As, record: Dict): Promise<O> {
    assert.dict(record);

    const pk = as.pk;
    const collection = await this.#collection(as.table);

    const doc: Dict = {};
    let pk_value: unknown = null;

    if (!is.null(pk)) {
      const type = as.types[pk];

      if (pk in record) {
        pk_value = record[pk];
        doc._id = base.is_uuid_type(type)
          ? await bind_value(type, pk_value)
          : pk_value;
      } else if (as.generate_pk !== false) {
        const generated = await this.#generate_pk(as);
        // convert to user-facing value
        pk_value = generated;
        doc._id = base.is_uuid_type(type)
          ? await bind_value(type, generated)
          : generated;
      } else {
        throw E.pk_required(pk);
      }
    }

    for (const [field, value] of Object.entries(record)) {
      if (field === pk) continue;
      doc[field] = await bind_value(as.types[field], value);
    }

    await collection.insertOne(doc);

    const result: Dict = { ...record };
    if (!is.null(pk) && !(pk in record) && !is.null(pk_value)) {
      result[pk] = pk_value;
    }

    return result as O;
  }

  async createMany<O extends Dict>(
    as: As,
    records: readonly Dict[],
  ): Promise<O[]> {
    if (records.length === 0) return [];
    for (const record of records) assert.dict(record);

    const collection = await this.#collection(as.table);
    const pk = as.pk;
    const generated_count = !is.null(pk) &&
      !base.is_uuid_type(as.types[pk])
      ? records.filter(record => !(pk in record)).length
      : 0;
    let generated: string | number | bigint | undefined = generated_count > 0
      ? await this.#reserve_pks(as, generated_count)
      : undefined;
    const docs: Dict[] = [];
    const results: Dict[] = [];

    for (const record of records) {
      const doc: Dict = {};
      const result: Dict = { ...record };
      if (!is.null(pk)) {
        const type = as.types[pk];
        let pk_value: unknown;
        if (pk in record) {
          pk_value = record[pk];
        } else {
          if (as.generate_pk === false) throw E.pk_required(pk);
          if (base.is_uuid_type(type)) generated = base.generate_uuid(type);
          else if (is.undefined(generated)) {
            throw new Error("missing key reservation");
          }
          pk_value = generated;
          result[pk] = pk_value;
          if (is.bigint(generated)) generated++;
          else if (is.number(generated)) generated++;
        }
        doc._id = base.is_uuid_type(type)
          ? await bind_value(type, pk_value)
          : pk_value;
      }
      for (const [field, value] of Object.entries(record)) {
        if (field !== pk) doc[field] = await bind_value(as.types[field], value);
      }
      docs.push(doc);
      results.push(result);
    }

    const session = this.#client!.startSession();
    try {
      await session.withTransaction(async () => {
        await collection.insertMany(docs, { ordered: true, session });
      });
    } finally {
      await session.endSession();
    }
    return results as O[];
  }

  read(as: As, args: {
    count: true;
    where: DataDict;
    with?: never;
  }): Promise<number>;
  read(as: As, args: {
    where: DataDict;
    fields?: string[];
    limit?: number;
    sort?: Sort;
    with?: With;
  }): Promise<Dict[]>;
  async read(as: As, args: {
    count?: true;
    where: DataDict;
    fields?: string[];
    limit?: number;
    offset?: number;
    sort?: Sort;
    with?: With;
  }) {
    assert.dict(args.where);

    if (args.count === true) return this.#count(as, args.where);

    // relations always use phased approach
    if (base.withed(args)) return this.#read_phased(as, args);

    return this.#read(as, args);
  }

  async #count(as: As, where: DataDict) {
    const filter = await bind(as, where);
    const collection = await this.#collection(as.table);
    const count = await collection.countDocuments(filter);
    return count;
  }

  async #read(as: As, args: {
    where: DataDict;
    fields?: string[];
    limit?: number;
    offset?: number;
    sort?: Sort;
  }) {
    const filter = await bind(as, args.where);
    const collection = await this.#collection(as.table);
    const projection = get_projection(as.pk, args.fields);
    const sort = get_sort(args.sort);
    const limit = get_limit(args.limit);
    const options: Dict = { useBigInt64: true };

    if (is.defined(projection)) options.projection = projection;
    if (is.defined(sort)) options.sort = sort;

    const cursor = collection.find(filter, options).limit(limit);
     if (is.defined(args.offset)) cursor.skip(args.offset);
    const docs = await cursor.toArray();

    return docs.map(doc => this.#unbind(as, doc));
  }

  async #read_phased(as: As, args: {
    where: DataDict;
    fields?: string[];
    limit?: number;
    sort?: Sort;
    with: With;
  }) {
    const fields = base.expand(as, args.fields, args.with);
    const rows = await this.#read(as, { ...args, fields });
    const out = rows.map(row => base.project(row, args.fields));

    for (const [name, relation] of Object.entries(args.with)) {
      await this.#attach_relation(as, { rows, out, name, relation });
    }

    return out;
  }

  async #attach_relation(as: As, args: {
    rows: Dict[];
    out: Dict[];
    name: string;
    relation: NonNullable<With[string]>;
  }) {
    const relation = args.relation;

    const by = relation.reverse ? relation.as.pk : relation.fk;
    if (is.null(by)) throw E.relation_requires_pk("target");

    const parent_by = relation.reverse ? relation.fk : as.pk;
    if (is.null(parent_by)) throw E.relation_requires_pk("parent");

    const join_values = [...new Set(
      args.rows.map(r => r[parent_by]).filter(v => !is.nullish(v)),
    )];

    const is_many = relation.kind === "many";
    const empty = is_many ? [] : null;

    if (join_values.length === 0) {
      for (const row of args.out) row[args.name] = empty;
      return;
    }

    const related = await this.#load_related({ by, join_values, ...relation });
    const grouped = new Map<unknown, Dict[]>();

    for (const row of related) {
      const key = row[by];
      grouped.set(key, grouped.get(key)?.concat(row) ?? [row]);
    }

    for (let i = 0; i < args.out.length; i++) {
      const join_value = args.rows[i][parent_by];

      if (is.nullish(join_value)) {
        args.out[i][args.name] = empty;
        continue;
      }

      const rows = grouped.get(join_value) ?? [];
      args.out[i][args.name] = is_many
        ? rows.map(r => base.project(r, relation.fields))
        : rows[0] ? base.project(rows[0], relation.fields) : null;
    }
  }

  async #load_related(args: {
    as: As;
    by: string;
    join_values: unknown[];
    where: DataDict;
    fields?: string[];
    sort?: Sort;
    kind?: "one" | "many";
    limit?: number;
  }) {
    // build filter with $in for join values
    const filter = await bind(args.as, args.where);
    const by_field = this.#to_mongo_pk(args.by, args.as.pk);
    // convert join values to ObjectId if needed
    const fk_type = args.as.types[args.by];
    const in_values = base.is_uuid_type(fk_type)
      ? await Promise.all(args.join_values.map(v => bind_value(fk_type, v as string)))
      : args.join_values;

    filter[by_field] = { $in: in_values };

    const collection = await this.#collection(args.as.table);
    const fields_with_by = base.fields(args.fields, args.by);
    const projection = get_projection(args.as.pk, fields_with_by);
    const sort = get_sort(args.sort);

    const options: Dict = { useBigInt64: true };
    if (projection) options.projection = projection;
    if (sort) options.sort = sort;

    // for per-parent limits, fetch all and slice in memory
    // MongoDB doesn't have native per-group limit like SQL's ROW_NUMBER
    const docs = await collection.find(filter, options).toArray();
    const rows = docs.map(doc => this.#unbind(args.as, doc));

    // apply per-parent limit if needed
    const per_parent = args.kind === "one" ? 1 : args.limit;
    if (is.defined(per_parent)) {
      const grouped = new Map<unknown, Dict[]>();
      for (const row of rows) {
        const key = row[args.by];
        const group = grouped.get(key) ?? [];
        if (group.length < per_parent) {
          group.push(row);
          grouped.set(key, group);
        }
      }
      return [...grouped.values()].flat();
    }

    return rows;
  }

  async update(as: As, args: { set: DataDict; where: DataDict }) {
    assert.nonempty(args.set);
    assert.dict(args.where);

    const filter = await bind(as, args.where);
    const collection = await this.#collection(as.table);

    const $set: Dict = {};
    const $unset: Dict = {};

    for (const [field, value] of Object.entries(args.set)) {
      const mongo_field = this.#to_mongo_pk(field, as.pk);
      if (is.null(value)) {
        $unset[mongo_field] = "";
      } else {
        $set[mongo_field] = await bind_value(as.types[field], value);
      }
    }

    const update: Dict = {};
    if (Object.keys($set).length > 0) update.$set = $set;
    if (Object.keys($unset).length > 0) update.$unset = $unset;

    const result = await collection.updateMany(filter, update);
    return result.modifiedCount;
  }

  async delete(as: As, args: { where: DataDict }) {
    assert.nonempty(args.where);

    const filter = await bind(as, args.where);
    const collection = await this.#collection(as.table);

    const result = await collection.deleteMany(filter);
    return result.deletedCount;
  }
}
