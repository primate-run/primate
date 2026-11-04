import typemap from "#typemap";
import type {
  As,
  DataDict,
  PK, ReadArgs, ReadRelationsArgs,
  Schema, Sort,
  SQLOptions,
  SQLResult,
  SQLDB,
  Types, With,
} from "@primate/core/db";
import base from "@primate/core/db";
import E from "@primate/core/db/errors";
import sql from "@primate/core/db/sql";
import assert from "@rcompat/assert";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import type { PrimitiveParam } from "@rcompat/sqlite";
import Client from "@rcompat/sqlite";
import type { Dict } from "@rcompat/type";
import type { DataKey, Parsed } from "pema";
import p from "pema";

type Binds = Dict<PrimitiveParam>;
type CMP_OPERATOR = ">" | ">=" | "<" | "<=";

const BIND_BY = "$";
const Q = sql.Q;

const schema = p({
  database: p.string.default(":memory:"),
  readonly: p.boolean.default(false),
});

type ParsedConfig = ReturnType<typeof schema.parse>;

function like_to_glob(pattern: string) {
  return pattern
    .replace(/\\%/g, "<<PERCENT>>")
    .replace(/\\_/g, "<<UNDERSCORE>>")
    .replace(/\[/g, "<<LBRACKET>>")
    .replace(/\]/g, "<<RBRACKET>>")
    .replace(/\*/g, "[*]")
    .replace(/\?/g, "[?]")
    .replace(/%/g, "*")
    .replace(/_/g, "?")
    .replace(/<<PERCENT>>/g, "%")
    .replace(/<<UNDERSCORE>>/g, "_")
    .replace(/<<LBRACKET>>/g, "[[]")
    .replace(/<<RBRACKET>>/g, "[]]");
}

function u_cmp(field: string, a: string, b: string, op: CMP_OPERATOR) {
  const la = `LENGTH(${a})`;
  const lb = `LENGTH(${b})`;

  switch (op) {
    case ">":
      return `${la}>${lb} OR (${la}=${lb} AND ${a}>${b})`;
    case ">=":
      return `${a}=${b} OR ${la}>${lb} OR (${la}=${lb} AND ${a}>${b})`;
    case "<":
      return `${la}<${lb} OR (${la}=${lb} AND ${a}<${b})`;
    case "<=":
      return `${a}=${b} OR ${la}<${lb} OR (${la}=${lb} AND ${a}<${b})`;
    default:
      throw E.operator_unknown(field, op);
  }
}

function i_cmp(field: string, binding: string, op: ">" | ">=" | "<" | "<=") {
  const a = `CAST(${field} AS TEXT)`;
  const b = `CAST(${binding} AS TEXT)`;
  const a_neg = `(${a} LIKE '-%')`;
  const b_neg = `(${b} LIKE '-%')`;
  const a_abs = `CASE WHEN ${a_neg} THEN SUBSTR(${a}, 2) ELSE ${a} END`;
  const b_abs = `CASE WHEN ${b_neg} THEN SUBSTR(${b}, 2) ELSE ${b} END`;

  const is_gt = op === ">" || op === ">=";
  const strict = op === ">" || op === "<";

  const pos_neg_case = is_gt
    ? `(${a_neg} = 0 AND ${b_neg} = 1)`
    : `(${a_neg} = 1 AND ${b_neg} = 0)`;

  const abs_op_positive = strict ? op : (is_gt ? ">" : "<");
  const abs_op_negative = is_gt ? (strict ? "<" : "<=") : (strict ? ">" : ">=");

  const same_sign = `(${a_neg} = ${b_neg} AND (` +
    `(${a_neg} = 0 AND (${u_cmp(field, a, b, abs_op_positive)})) OR ` +
    `(${a_neg} = 1 AND (${u_cmp(field, a_abs, b_abs, abs_op_negative)}))` +
    "))";

  const core = `${pos_neg_case} OR ${same_sign}`;
  return strict ? `(${core})` : `(${a} = ${b} OR (${core}))`;
}

function cmp_expr(field: string, key: string, op: string, datatype: string) {
  const rhs = `${BIND_BY}${key}`;
  const sql_op = sql.OPS[op];
  assert.defined(sql_op, E.operator_unknown(field, op));

  if (base.BIGINT_STRING_TYPES.includes(datatype)) {
    const cmp = base.UNSIGNED_BIGINT_TYPES.includes(datatype)
      ? u_cmp(field, `CAST(${field} AS TEXT)`, `CAST(${rhs} AS TEXT)`, sql_op)
      : i_cmp(field, rhs, sql_op);
    return `(${cmp})`;
  }

  return `${field} ${sql_op} ${rhs}`;
}

function like(field: string, key: string, case_insensitive: boolean) {
  const rhs = `${BIND_BY}${key}`;

  if (case_insensitive) return `LOWER(${field}) LIKE LOWER(${rhs})`;

  return `CAST(${field} AS TEXT) GLOB ${rhs}`;
}

function get_column(key: DataKey) {
  return typemap[key].column;
}

function bind_one(key: DataKey, value: unknown) {
  return is.null(value) ? null : typemap[key].bind(value as never);
}

function unbind_one(key: DataKey, value: unknown) {
  return typemap[key].unbind(value as never);
}

async function bind(types: Types, fields: Dict) {
  const out: Binds = {};

  for (const [key, value] of Object.entries(fields)) {
    const raw = key.startsWith("s_") ? key.slice(2) : key;
    const type = types[raw.split("__")[0]];

    if (is.dict(value) && type !== "json") throw E.operator_scalar(key);

    out[`${BIND_BY}${key}`] = await bind_one(type, value);
  }

  return out;
}

function unbind(types: Types, row: Dict) {
  return sql.unbind<ReturnType<typeof unbind_one>>(types, row, unbind_one);
}

function columns_to_types(type: string): DataKey[] {
  const t = type.toUpperCase();
  if (t === "TEXT") return [
    "string", "url", "time", "datetime", "json",
    "u64", "u128", "i64", "i128",
    ...base.UUID_TYPES,
  ];
  if (t === "INTEGER") return [
    "boolean", "i8", "u8", "i16", "u16", "i32", "u32",
  ];
  if (t === "REAL") return ["f32", "f64"];
  if (t === "BLOB") return ["blob"];
  return [];
}

export default class SQLite implements SQLDB<Client> {
  #database: string;
  #config: ParsedConfig;
  #factory: () => Client;
  #client?: Client;
  #debug = false;
  #explain: Dict<{ query: string; plans: string[] }> = {};
  #write = Promise.resolve();
  #scoped = false;
  #failure?: unknown;

  static config: typeof schema.input;

  constructor(config?: typeof schema.input, options?: { debug?: boolean }) {
    const parsed = schema.parse(config);
    this.#config = parsed;
    this.#database = parsed.database;
    this.#factory = () => new Client(parsed.database, {
      readonly: parsed.readonly,
      safeIntegers: true,
    });
    this.#debug = options?.debug ?? false;
  }

  async #exclusive<O>(operation: () => Promise<O>): Promise<O> {
    if (this.#scoped) return await operation();
    const release = await this.#acquire();
    try {
      return await operation();
    } finally {
      release();
    }
  }

  async #acquire() {
    const previous = this.#write;
    let release!: () => void;
    this.#write = new Promise<void>(resolve => { release = resolve; });
    await previous;
    return release;
  }

  get #db() {
    if (is.defined(this.#failure)) throw this.#failure;
    return this.#client ??= this.#factory();
  }

  get client() {
    return this.#db;
  }

  #sql(query: string) {
    return this.#db.prepare(query);
  }

  #all<T>(query: string, binds?: Binds) {
    const statement = this.#sql(query);
    try {
      return statement.all(binds) as T[];
    } finally {
      statement.close();
    }
  }

  #run(query: string, binds?: Binds) {
    const statement = this.#sql(query);
    try {
      return statement.run(binds);
    } finally {
      statement.close();
    }
  }

  #query_all(as: As, query: string, binds: Binds) {
    this.#capture(as.table, query, binds);
    const rows = this.#all<Dict>(query, binds);
    return rows.map(r => unbind(as.types, r));
  }

  #query_run(query: string, binds: Binds) {
    return Number(this.#run(query, binds).changes);
  }

  #introspect(db: Client, table: string): Dict<DataKey[]> | null {
    type PragmaRow = { name: string; type: string };
    const statement = db.prepare(`PRAGMA table_info(${sql.quote(table)})`);
    let rows: PragmaRow[];
    try {
      rows = statement.all() as PragmaRow[];
    } finally {
      statement.close();
    }
    if (rows.length === 0) return null;

    const result: Dict<DataKey[]> = {};
    for (const row of rows) {
      const candidates = columns_to_types(row.type);
      if (candidates.length > 0) result[row.name] = candidates;
    }
    return result;
  }

  async #introspect_readonly(table: string) {
    if (is.defined(this.#client) || this.#database === ":memory:") {
      return this.#introspect(this.#db, table);
    }
    if (!await fs.ref(this.#database).exists()) return null;

    const db = new Client(this.#database, {
      readonly: true,
      safeIntegers: true,
    });
    try {
      return this.#introspect(db, table);
    } finally {
      db.close();
    }
  }

  #capture(table: string, query: string, binds: Binds) {
    if (!this.#debug) return;

    type Details = { detail: string }[];

    const rows = this.#all<Details[number]>(
      `EXPLAIN QUERY PLAN ${query}`,
      binds,
    );
    this.#explain[table] = { query, plans: rows.map(r => r.detail) };
  }

  get explain() {
    return this.#explain;
  }

  /**
   * Holds SQLite's database-wide `BEGIN IMMEDIATE` write fence. Ordinary
   * operations on this instance wait rather than entering the scoped client.
   */
  transaction() {
    return base.transaction.start(this, async () => {
      const release = await this.#acquire();
      try {
        this.#db.exec("BEGIN IMMEDIATE");
      } catch (error) {
        release();
        throw error;
      }

      const executor = new SQLite(this.#config, { debug: this.#debug });
      executor.#client = this.#db;
      executor.#scoped = true;
      let released = false;
      const end = () => {
        if (released) return;
        release();
        released = true;
      };

      return {
        executor,
        commit: async () => {
          this.#db.exec("COMMIT");
          end();
        },
        rollback: async () => {
          try {
            this.#db.exec("ROLLBACK");
          } catch (error) {
            this.#failure = error;
            executor.#failure = error;
            try {
              this.#client?.close();
            } catch {
              // Preserve the rollback error and keep this instance failed.
            }
            this.#client = undefined;
            executor.#client = undefined;
            end();
            throw error;
          }
          end();
        },
      };
    });
  }

  async lock(as: As, args: ReadArgs) {
    return await this.read(as, args);
  }

  get schema(): Schema {
    return {
      create: (table, pk, types) => {
        const columns: string[] = [];

        for (const [key, value] of Object.entries(types)) {
          const column_type = get_column(value);
          const column = `${sql.quote(key)} ${column_type}`;
          const is_int = column_type === "INTEGER";
          if (key === pk.name) {
            const generate = pk.generate && is_int ? " AUTOINCREMENT" : "";
            columns.push(`${column} PRIMARY KEY${generate}`);
          } else {
            columns.push(column);
          }
        }

        this.#db.exec(Q`CREATE TABLE IF NOT EXISTS ${table} (${columns})`);
        this.#db.exec(`CREATE TABLE IF NOT EXISTS "__primate_sequences" (
          "id" TEXT PRIMARY KEY, "value" TEXT NOT NULL
        )`);
      },
      delete: (table: string) => {
        this.#db.exec(Q`DROP TABLE IF EXISTS ${table}`);
        this.#db.exec(`CREATE TABLE IF NOT EXISTS "__primate_sequences" (
          "id" TEXT PRIMARY KEY, "value" TEXT NOT NULL
        )`);
        this.#db.exec(`DELETE FROM "__primate_sequences"
          WHERE SUBSTR("id", 1, LENGTH(?)) = ?`, `${table}.`, `${table}.`);
      },
      introspect: table => this.#introspect_readonly(table),
      alter: async (table, diff) => {
        const existing = await this.schema.introspect(table);
        if (is.null(existing)) throw E.table_not_found(table);

        for (const [from, to] of diff.rename) {
          this.#db.exec(Q`ALTER TABLE ${table}
            RENAME COLUMN ${[sql.quote(from)]} TO ${[sql.quote(to)]}`);
          this.#db.exec(`CREATE TABLE IF NOT EXISTS "__primate_sequences" (
            "id" TEXT PRIMARY KEY, "value" TEXT NOT NULL
          )`);
          this.#db.exec(`UPDATE "__primate_sequences" SET "id" = ?
            WHERE "id" = ?`, `${table}.${to}`, `${table}.${from}`);
        }

        for (const field of diff.drop) {
          this.#db.exec(Q`ALTER TABLE ${table}
            DROP COLUMN ${[sql.quote(field)]}`);
          this.#db.exec(`DELETE FROM "__primate_sequences"
            WHERE "id" = ?`, `${table}.${field}`);
        }
        for (const [field, type] of Object.entries(diff.add)) {
          this.#db.exec(Q`ALTER TABLE ${table}
            ADD COLUMN ${[`${sql.quote(field)} ${get_column(type)}`]}`);
        }
      },
    };
  }

  #where(types: Types, where: DataDict, alias?: string) {
    const fields = Object.keys(where);
    if (fields.length === 0) return "";

    const parts: string[] = [];

    for (const field of fields) {
      const value = where[field];
      const datatype = types[field];
      const q = sql.quote(field);
      const quoted = is.defined(alias) ? `${alias}.${q}` : q;

      if (is.null(value)) {
        parts.push(`${quoted} IS NULL`);
        continue;
      }

      if (is.dict(value)) {
        const ops = Object.entries(value);
        if (ops.length === 0) throw E.operator_empty(field);

        for (const [op] of ops) {
          const bound_key = sql.bindKey(field, op);

          switch (op) {
            case "$like":
              parts.push(like(quoted, bound_key, false));
              break;
            case "$ilike":
              parts.push(like(quoted, bound_key, true));
              break;
            case "$ne":
              parts.push(`${quoted} != ${BIND_BY}${bound_key}`);
              break;
            case "$gt":
            case "$gte":
            case "$lt":
            case "$lte":
            case "$after":
            case "$before":
              parts.push(cmp_expr(quoted, bound_key, op, datatype));
              break;
            case "$in": {
              const arr = (value as Dict).$in as unknown[];
              const placeholders = arr.map((_, i) =>
                `${BIND_BY}${sql.bindKey(field, `in${i}`)}`);
              parts.push(`${quoted} IN (${placeholders.join(", ")})`);
              break;
            }
            default:
              throw E.operator_unknown(field, op);
          }
        }
        continue;
      }

      parts.push(`${quoted} = ${BIND_BY}${field}`);
    }

    return `WHERE ${parts.join(" AND ")}`;
  }

  async #bind_where(types: Types, where: DataDict): Promise<Binds> {
    const filtered: DataDict = {};

    for (const [field, value] of Object.entries(where)) {
      if (is.null(value)) continue;

      if (is.dict(value)) {
        const ops = Object.entries(value);

        for (const [op, op_value] of ops) {
          const bound_key = sql.bindKey(field, op);

          switch (op) {
            case "$like":
              filtered[bound_key] = like_to_glob(op_value as string);
              break;
            case "$ilike":
            case "$gte":
            case "$gt":
            case "$after":
            case "$lte":
            case "$lt":
            case "$before":
            case "$ne":
              filtered[bound_key] = op_value;
              break;
            case "$in": {
              const arr = op_value as unknown[];
              for (let i = 0; i < arr.length; i++) {
                const bound_key = sql.bindKey(field, `in${i}`);
                filtered[bound_key] = arr[i] as DataDict[string];
              }
              break;
            }
            default:
              throw E.operator_unknown(field, op);
          }
        }
        continue;
      }

      filtered[field] = value;
    }

    return bind(types, filtered);
  }

  #set(set: DataDict) {
    const columns = Object.keys(set);

    if (columns.length === 0) throw E.field_required("set");

    return Q`SET ${columns.map(c => `${sql.quote(c)}=${BIND_BY}s_${c}`)}`;
  }

  async #bind_set(types: Types, set: DataDict) {
    const columns = Object.keys(set);

    if (columns.length === 0) throw E.field_required("set");

    const raw = Object.fromEntries(columns.map(c => [`s_${c}`, set[c]]));

    return await bind(types, raw);
  }

  #generate_pk(as: As) {
    const pk = as.pk!;
    const type = as.types[pk];

    if (base.is_uuid_type(type)) return base.generate_uuid(type);

    if (base.BIGINT_STRING_TYPES.includes(type)) {
      const query = Q`SELECT ${pk} AS v
        FROM ${as.table} ORDER BY LENGTH(${pk}) DESC, ${pk} DESC LIMIT 1`;
      const rows = this.#all<{ v: PK }>(query);
      return rows[0]?.v ? BigInt(rows[0].v) + 1n : 1n;
    }

    throw "unreachable";
  }

  #create(record: Dict) {
    const fields = Object.keys(record);
    return [
      fields.map(sql.quote),
      fields.map(field => `${BIND_BY}${field}`),
    ];
  }

  async sequence(as: As, records: readonly Dict[]): Promise<Dict[]> {
    if ((as.sequences?.length ?? 0) === 0) return records.map(r => ({ ...r }));
    return await this.#exclusive(async () => {
      if (!this.#scoped) this.#db.exec("BEGIN IMMEDIATE");
      try {
        if (!this.#scoped) {
          this.#db.exec(`CREATE TABLE IF NOT EXISTS "__primate_sequences" (
            "id" TEXT PRIMARY KEY, "value" TEXT NOT NULL
          )`);
        }
        let prepared = records.map(record => ({ ...record }));
        for (const field of as.sequences!) {
          const id = `${as.table}.${field}`;
          const type = as.types[field];
          const column = sql.quote(field);
          const table = sql.quote(as.table);
          const maximum_statement = base.UNSIGNED_BIGINT_TYPES.includes(type)
            ? this.#sql(`SELECT ${column} AS value FROM ${table}
              WHERE ${column} IS NOT NULL
              ORDER BY LENGTH(${column}) DESC, ${column} DESC LIMIT 1`)
            : this.#sql(`SELECT MAX(${column}) AS value FROM ${table}`);
          let maximum: { value: number | string | null }[];
          try {
            maximum = maximum_statement.all() as typeof maximum;
          } finally {
            maximum_statement.close();
          }
          const initial = maximum[0]?.value ?? 0;
          this.#db.exec(`INSERT OR IGNORE INTO "__primate_sequences"
            ("id", "value") VALUES (?, ?)`, id, String(initial));
          const statement = this.#sql(`SELECT "value"
            FROM "__primate_sequences" WHERE "id" = ?`);
          let rows: { value: string }[];
          try {
            rows = statement.all(id) as { value: string }[];
          } finally {
            statement.close();
          }
          const row = rows[0];
          const allocated = base.sequence(
            prepared, field, type, BigInt(row.value),
          );
          if (allocated.exhausted) throw E.sequence_exhausted(as.table, field);
          this.#db.exec(`UPDATE "__primate_sequences" SET "value" = ?
            WHERE "id" = ?`, allocated.high.toString(), id);
          prepared = allocated.prepared;
        }
        if (!this.#scoped) this.#db.exec("COMMIT");
        return prepared;
      } catch (error) {
        if (!this.#scoped) this.#db.exec("ROLLBACK");
        throw error;
      }
    });
  }

  async create<O extends Dict>(as: As, record: Dict): Promise<O> {
    return await this.#exclusive(() => this.#create_record<O>(as, record));
  }

  async #create_record<O extends Dict>(as: As, record: Dict): Promise<O> {
    assert.dict(record);

    const pk = as.pk;
    const table = as.table;

    // PK provided or none defined, simple insert
    if (is.null(pk) || pk in record) {
      const [keys, values] = this.#create(record);
      const query = keys.length > 0
        ? Q`INSERT INTO ${as.table} (${keys}) VALUES (${values})`
        : Q`INSERT INTO ${as.table} DEFAULT VALUES`;
      this.#run(query, await bind(as.types, record));
      return record as O;
    }

    if (as.generate_pk === false) throw E.pk_required(pk);

    const type = as.types[pk];

    // integer types, use RETURNING
    if (!base.BIGINT_STRING_TYPES.includes(type) && !base.is_uuid_type(type)) {
      const [keys, values] = this.#create(record);
      const query = keys.length > 0
        ? Q`INSERT INTO ${table} (${keys}) VALUES (${values}) RETURNING ${pk}`
        : Q`INSERT INTO ${table} DEFAULT VALUES RETURNING ${pk}`;
      const rows = this.#all<Dict>(query, await bind(as.types, record));
      const pk_value = unbind_one(type, rows[0][pk]);
      return { ...record, [pk]: pk_value } as O;
    }

    // string or bigint, generate manually
    const pk_value = this.#generate_pk(as);
    const to_insert = { ...record, [pk]: pk_value } as DataDict;
    const [keys, values] = this.#create(to_insert);
    const query = Q`INSERT INTO ${table} (${keys}) VALUES (${values})`;
    this.#run(query, await bind(as.types, to_insert));
    return to_insert as O;
  }

  async createMany<O extends Dict>(
    as: As,
    records: readonly Dict[],
  ): Promise<O[]> {
    if (records.length === 0) return [];
    for (const record of records) assert.dict(record);

    const pk = as.pk;
    const client_generated_pk = !is.null(pk) && records.some(record =>
      !(pk in record) && (
        base.is_uuid_type(as.types[pk]) ||
        base.BIGINT_STRING_TYPES.includes(as.types[pk])
      ),
    );
    const field_count = Math.max(1, Object.keys(as.types).filter(field =>
      records.some(record => field in record) ||
      client_generated_pk && field === pk,
    ).length);
    const parameter_count = field_count * records.length;
    const limit = 32_766;
    if (parameter_count > limit) {
      throw E.batch_parameters_exceeded(limit, parameter_count);
    }

    return await this.#exclusive(async () => {
      if (!this.#scoped) this.#db.exec("BEGIN IMMEDIATE");
      try {
        const prepared: Dict[] = [];
        let generated_bigint: bigint | undefined;
        let database_generated = false;

        for (const record of records) {
          if (is.null(pk) || pk in record) {
            prepared.push(record);
            continue;
          }
          if (as.generate_pk === false) throw E.pk_required(pk);
          const type = as.types[pk];
          if (base.is_uuid_type(type)) {
            prepared.push({ ...record, [pk]: base.generate_uuid(type) });
          } else if (base.BIGINT_STRING_TYPES.includes(type)) {
            generated_bigint = is.undefined(generated_bigint)
              ? this.#generate_pk(as) as bigint
              : generated_bigint + 1n;
            prepared.push({ ...record, [pk]: generated_bigint });
          } else {
            database_generated = true;
            prepared.push(record);
          }
        }

        let fields = Object.keys(as.types).filter(field =>
          prepared.some(record => field in record),
        );
        if (fields.length === 0) fields = [Object.keys(as.types)[0]];

        const params: Dict = {};
        const values: string[] = [];
        for (let i = 0; i < prepared.length; i++) {
          const placeholders: string[] = [];
          for (const field of fields) {
            const key = `${field}__${i}`;
            params[key] = field in prepared[i] ? prepared[i][field] : null;
            placeholders.push(`${BIND_BY}${key}`);
          }
          values.push(`(${placeholders.join(", ")})`);
        }

        const returning = database_generated
          ? ` RETURNING ${sql.quote(pk!)}`
          : "";
        const query = `INSERT INTO ${sql.quote(as.table)} (${
          fields.map(sql.quote).join(", ")
        }) VALUES ${values.join(", ")}${returning}`;
        const bound = await bind(as.types, params);
        const rows = database_generated
          ? this.#all<Dict>(query, bound)
          : (this.#run(query, bound), []);
        if (!this.#scoped) this.#db.exec("COMMIT");

        if (!database_generated) return prepared as O[];
        const type = as.types[pk!];
        return prepared.map((record, index) => pk! in record
          ? record as O
          : { ...record, [pk!]: unbind_one(type, rows[index][pk!]) } as O);
      } catch (error) {
        if (!this.#scoped) this.#db.exec("ROLLBACK");
        throw error;
      }
    });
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
    return await this.#exclusive(() => this.#read(as, args));
  }

  async #read(as: As, args: {
    count?: true;
    where: DataDict;
    fields?: string[];
    limit?: number;
    offset?: number;
    sort?: Sort;
    with?: With;
  }) {
    assert.dict(args.where);

    this.#explain = {};

    if (args.count === true) return this.#count(as, args.where);

    if (base.withed(args)) {
      return sql.joinable(as, args.with)
        ? this.#read_joined(as, args)
        : this.#read_phased(as, args);
    }

    return this.#read_base(as, args);
  }

  async #count(as: As, where: DataDict) {
    const WHERE = this.#where(as.types, where);
    const binds = await this.#bind_where(as.types, where);
    const table = as.table;
    const query = `SELECT COUNT(*) AS n FROM ${sql.quote(table)} ${WHERE}`;

    this.#capture(table, query, binds);

    const rows = this.#all<{ n: bigint }>(query, binds);

    const length = rows.length;
    assert.true(length === 1, E.record_number_invalid(length, "count"));

    const n = rows[0].n;
    assert.bigint(n, E.return_invalid(n, "bigint", "count"));

    if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw E.count_overflow(table, n);

    return Number(n);
  }

  async #read_base(as: As, args: ReadArgs) {
    const query = this.#base_query(as, args);
    const binds = await this.#bind_where(as.types, args.where);
    return this.#query_all(as, query, binds);
  }

  async #read_phased(as: As, args: ReadRelationsArgs) {
    const fields = base.expand(as, args.fields, args.with);
    const rows = await this.#read_base(as, { ...args, fields });
    const out = rows.map(row => base.project(row, args.fields));

    for (const [table, relation] of Object.entries(args.with)) {
      await this.#attach_relation(as, { rows, out, table, relation });
    }

    return out;
  }

  async #attach_relation(as: As,
    args: {
      rows: Dict[];
      out: Dict[];
      table: string;
      relation: NonNullable<With[string]>;
    },
  ) {
    const relation = args.relation;
    const reverse = assert.maybe.boolean(relation.reverse) ?? false;

    const by = reverse ? relation.as.pk : relation.fk;
    if (is.null(by)) throw E.relation_requires_pk("target");

    const parent_by = reverse ? relation.fk : as.pk;
    if (is.null(parent_by)) throw E.relation_requires_pk("parent");

    const join_values = [...new Set(
      args.rows.map(r => r[parent_by]).filter(v => !is.nullish(v)),
    )];
    const is_many = relation.kind === "many";
    const many = is_many ? [] : null;

    if (join_values.length === 0) {
      for (const row of args.out) row[args.table] = many;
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
        args.out[i][args.table] = many;
        continue;
      }

      const rows = grouped.get(join_value) ?? [];
      args.out[i][args.table] = is_many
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
    const per_parent = args.kind === "one" ? 1 : args.limit;
    const in_binds: DataDict = {};
    const placeholders: string[] = [];
    for (let i = 0; i < args.join_values.length; i++) {
      const key = `${args.by}__in${i}`;
      in_binds[key] = args.join_values[i] as DataDict[string];
      placeholders.push(`${BIND_BY}${key}`);
    }
    const where = this.#where(args.as.types, args.where);
    const where_part = where ? where.slice("WHERE ".length) : "";
    const in_part = Q`${args.by} IN (${placeholders})`;

    const where_parts = where_part
      ? [`(${where_part})`, `(${in_part})`]
      : [in_part];
    const WHERE = `WHERE ${where_parts.join(" AND ")}`;

    const all_columns = Object.keys(args.as.types);
    const fields = is.defined(args.fields) && args.fields.length > 0
      ? args.fields
      : all_columns;
    const SELECT = sql.columns(args.as.types, base.fields(fields, args.by));

    const base_order = `${sql.quote(args.by)} ASC`;
    const user_order = sql.orderBy(args.as.types, args.sort)
      .replace(/^ ORDER BY /, "");
    const ORDER_BY = user_order
      ? ` ORDER BY ${base_order}, ${user_order}`
      : ` ORDER BY ${base_order}`;

    const where_binds = await this.#bind_where(args.as.types, args.where);
    const in_binds_bound = await bind(args.as.types, in_binds);

    let query: string;
    let binds: Binds;

    const table = args.as.table;

    if (is.defined(per_parent)) {
      const per_key = `${args.by}__limit__per_parent`;

      query = `
        WITH ranked AS (
          SELECT
            ${SELECT},
            ROW_NUMBER() OVER (
              PARTITION BY ${sql.quote(args.by)}
              ${user_order ? `ORDER BY ${user_order}` : ""}
            ) AS __rn
          FROM ${sql.quote(table)}
          ${WHERE}
        )
        SELECT ${SELECT}
        FROM ranked
        WHERE __rn <= ${BIND_BY}${per_key}
        ${ORDER_BY}
      `;

      binds = {
        ...where_binds, ...in_binds_bound,
        [`${BIND_BY}${per_key}`]: per_parent,
      };
    } else {
      query = `SELECT ${SELECT} FROM ${sql.quote(table)} ${WHERE}${ORDER_BY}`;
      binds = { ...where_binds, ...in_binds_bound };
    }

    return this.#query_all(args.as, query, binds);
  }

  #join(as: As, aliases: Dict<string>, relation: NonNullable<With[string]>) {
    const reverse = assert.maybe.boolean(relation.reverse) ?? false;
    const parent_alias = aliases[as.table];
    const alias = aliases[relation.as.table];
    const table = sql.quote(relation.as.table);

    const by = reverse ? relation.as.pk : relation.fk;
    const parent_by = reverse ? relation.fk : as.pk;

    if (is.null(by)) throw E.relation_requires_pk("target");
    if (is.null(parent_by)) throw E.relation_requires_pk("parent");

    const left = `${alias}.${sql.quote(by)}`;
    const right = `${parent_alias}.${sql.quote(parent_by)}`;

    return `LEFT JOIN ${table} ${alias} ON ${left} = ${right}`;
  }

  #base_query(as: As, args: {
    fields?: string[];
    where: DataDict;
    sort?: Sort;
    limit?: number;
    offset?: number;
  }) {
    const SELECT = sql.columns(as.types, args.fields);
    const WHERE = this.#where(as.types, args.where);
    const ORDER_BY = sql.orderBy(as.types, args.sort);
    const LIMIT = sql.limit(args.limit);
    const OFFSET = is.defined(args.offset) ? ` OFFSET ${args.offset}` : "";
    const table = sql.quote(as.table);
    return `SELECT ${SELECT} FROM ${table} ${WHERE}${ORDER_BY}${LIMIT}${OFFSET}`;
  }

  async #read_joined(as: As, args: ReadRelationsArgs): Promise<Dict[]> {
    if (is.null(as.pk)) throw E.relation_requires_pk("parent");

    const tables = [as.table, ...Object.values(args.with).map(r => r.as.table)];
    const aliases = sql.aliases(tables);
    const alias = aliases[as.table];
    const fields = base.fields(args.fields, as.pk);

    // subquery for limited parents
    const SELECT = [
      sql.aliased(aliases, as, fields),
      ...Object.values(args.with).map(relation => {
        return sql.aliased(aliases, relation.as, !is.null(relation.as.pk)
          ? base.fields(relation.fields, relation.as.pk)
          : relation.fields);

      }),
    ].join(", ");
    const SUBQUERY = `(${this.#base_query(as, { ...args, fields })})`;
    const FROM = `${SUBQUERY} ${alias}`;
    const JOINS = Object.values(args.with)
      .map(relation => this.#join(as, aliases, relation))
      .join("\n");
    const ORDER_BY = sql.orderBy(as.types, args.sort, alias);

    const query = `SELECT ${SELECT} FROM ${FROM} ${JOINS} ${ORDER_BY}`;
    const binds = await this.#bind_where(as.types, args.where);
    const rows = this.#all<Dict>(query, binds);

    this.#capture(as.table, query, binds);

    return sql.nest(as, { rows, aliases }, args, unbind_one);
  }

  async update(as: As, args: { set: DataDict; where: DataDict }) {
    return await this.#exclusive(() => this.#update(as, args));
  }

  async #update(as: As, args: { set: DataDict; where: DataDict }) {
    assert.nonempty(args.set);
    assert.dict(args.where);

    const WHERE = this.#where(as.types, args.where);
    const where_binds = await this.#bind_where(as.types, args.where);
    const SET = this.#set(args.set);
    const set_binds = await this.#bind_set(as.types, args.set);
    const query = `UPDATE ${sql.quote(as.table)} ${SET} ${WHERE}`;

    return this.#query_run(query, { ...where_binds, ...set_binds });
  }

  async delete(as: As, args: { where: DataDict }) {
    return await this.#exclusive(() => this.#delete(as, args));
  }

  async #delete(as: As, args: { where: DataDict }) {
    assert.nonempty(args.where);

    const WHERE = this.#where(as.types, args.where);
    const query = `DELETE FROM ${sql.quote(as.table)} ${WHERE}`;
    const binds = await this.#bind_where(as.types, args.where);

    return this.#query_run(query, binds);
  }

  close() {
    this.#client?.close();
  }

  sql(query: string): Promise<void>;
  sql<Q extends string, O extends Parsed<unknown> | undefined = undefined>(
    options: SQLOptions<Q, O>,
  ): SQLResult<O>;
  async sql(request: string | {
    query: string;
    params?: Dict;
    output?: { parse(value: unknown): unknown };
  }) {
    return await this.#exclusive(async () => {
      const options = is.string(request) ? { query: request } : request;
      const binds: Binds = {};
      const query = base.replace_sql_parameters(
        options.query,
        options.params,
        name => {
          binds[`${BIND_BY}${name}`] = options.params![name] as PrimitiveParam;
          return `${BIND_BY}${name}`;
        },
      );
      if (is.undefined(options.output)) return void this.#run(query, binds);
      return options.output.parse(this.#all<Dict>(query, binds));
    });
  }
}
