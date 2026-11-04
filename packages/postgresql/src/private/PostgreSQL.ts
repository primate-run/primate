import typemap from "#typemap";
import type {
  As,
  DataDict,
  ForkableDB, ForkOptions, PK, PoolOptions, ReadArgs, ReadRelationsArgs,
  Schema,
  SQLOptions,
  SQLResult,
  Sort,
  SQLDB,
  Types, With,
} from "@primate/core/db";
import base from "@primate/core/db";
import E from "@primate/core/db/errors";
import sql from "@primate/core/db/sql";
import assert from "@rcompat/assert";
import is from "@rcompat/is";
import type { Dict, JSONValue } from "@rcompat/type";
import type { DataKey, Parsed } from "pema";
import p from "pema";
import type { Sql, TransactionSql } from "postgres";
import postgres from "postgres";

/** PostgreSQL endpoint, credentials, and optional pool controls. */
export type PostgreSQLConfig = {
  host?: string;
  port?: number;
  database: string;
  username?: string;
  password?: string;
  pool?: PoolOptions;
};

interface ExplainRow {
  "QUERY PLAN": string;
}

type UnsafeParams = Parameters<Sql["unsafe"]>[1];

const VALID_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
function Q(strings: TemplateStringsArray, ...values: (string | unknown[])[]) {
  return strings.reduce((result, string, i) => {
    if (i === values.length) return result + string;

    const value = values[i];
    let processed: string;

    if (is.array(value)) {
      processed = value.join(", ");
    } else if (is.string(value)) {

      processed = quote(value);
    } else {
      throw "Q: use only strings or arrays";
    }

    return result + string + processed;
  }, "");
}

function is_bigint_key(k: string) {
  return k === "u64" || k === "u128" || k === "i64" || k === "i128";
}

function quote(name: string) {
  if (!VALID_IDENTIFIER.test(name)) throw E.identifier_invalid(name);
  return `"${name}"`;
}

function ph(index: number, datakey: DataKey) {
  const cast = datakey === "json" ? "::jsonb" : "";
  return `$${index}${cast}`;
}

function order_by(types: Types, sort?: Sort, alias?: string) {
  if (is.undefined(sort)) return "";
  const entries = Object.entries(sort);
  if (entries.length === 0) return "";

  const parts = entries.map(([k, dir]) => {
    const d = String(dir).toLowerCase();
    const direction = d === "desc" ? "DESC" : "ASC";

    const quoted = is.defined(alias) ? `${alias}.${quote(k)}` : quote(k);
    const type = types[k];

    // if bigint-ish might be stored as TEXT/NUMERIC, force numeric ordering
    const expression = is_bigint_key(type) ? `(${quoted})::numeric` : quoted;

    return `${expression} ${direction}`;
  });

  return ` ORDER BY ${parts.join(", ")}`;
}

function get_column(key: DataKey) {
  return typemap[key].column;
}

function unbind_value(key: DataKey, value: unknown) {
  return typemap[key].unbind(value as never);
}

function unbind(types: Types, row: Dict) {
  return sql.unbind<ReturnType<typeof unbind_value>>(types, row, unbind_value);
}

function relation_order(types: Types, sort?: Sort) {
  if (is.undefined(sort)) return "";
  const entries = Object.entries(sort);
  if (entries.length === 0) return "";

  return entries.map(([k, dir]) => {
    const direction = dir.toLowerCase() === "desc" ? "DESC" : "ASC";
    const expression = k in types && is_bigint_key(types[k])
      ? Q`(${k})::numeric`
      : Q`${k}`;
    return `${expression} ${direction}`;
  }).join(", ");
}

interface IntrospectRow {
  column_name: string;
  data_type: string;
  numeric_precision: number;
  numeric_scale: number;
}

function columns_to_types(row: IntrospectRow): DataKey[] {
  const { data_type, numeric_precision, numeric_scale } = row;

  if (data_type === "text") return ["string", "url"];
  if (data_type === "uuid") return base.UUID_TYPES;
  if (data_type === "boolean") return ["boolean"];
  if (data_type === "smallint") return ["i8", "u8", "i16"];
  if (data_type === "integer") return ["u16", "i32"];
  if (data_type === "real") return ["f32"];
  if (data_type === "double precision") return ["f64"];
  if (
    data_type === "timestamp with time zone" ||
    data_type === "timestamp without time zone"
  ) return ["datetime"];
  if (data_type === "time without time zone") return ["time"];
  if (data_type === "jsonb") return ["json"];
  if (data_type === "bytea") return ["blob"];
  if (data_type === "bigint") return ["u32", "i64"];
  if (data_type === "numeric") {
    if (numeric_precision === 20 && numeric_scale === 0) return ["u64"];
    if (numeric_precision === 39 && numeric_scale === 0) return [
      "u128", "i128",
    ];
  }
  return [];
}

const pool_schema = p({
  max: p.uint.min(1).max(65_535).optional(),
  connectTimeout: p.uint.min(1).max(2_147_483_647).optional(),
  idleTimeout: p.uint.max(2_147_483_647).optional(),
});

const schema = p({
  host: p.string.default("localhost"),
  port: p.uint.port().default(5432),
  database: p.string,
  username: p.string.optional(),
  password: p.string.optional(),
  pool: pool_schema.optional(),
});

const fork_schema = p({ pool: pool_schema.optional() });

type ParsedConfig = ReturnType<typeof schema.parse>;

function create_client(config: ParsedConfig) {
  const { pool } = config;
  return postgres({
    db: config.database,
    host: config.host,
    port: config.port,
    user: config.username,
    pass: config.password,
    ...is.defined(pool?.max) ? { max: pool.max } : {},
    ...is.defined(pool?.connectTimeout)
      ? { connect_timeout: pool.connectTimeout / 1_000 }
      : {},
    ...is.defined(pool?.idleTimeout)
      ? { idle_timeout: pool.idleTimeout / 1_000 }
      : {},
    onnotice: () => { },
  });
}

export default class PostgreSQL
  implements SQLDB<Sql>, ForkableDB<Sql, PostgreSQL> {
  static config: PostgreSQLConfig;

  #factory: () => Sql;
  #client?: Sql;
  #transaction_client?: TransactionSql;
  #terminal?: unknown;
  #config: ParsedConfig;
  #debug = false;
  #explain: Dict<{ query: string; plans: string[] }> = {};

  constructor(config: PostgreSQLConfig, options?: { debug?: boolean }) {
    const parsed = schema.parse(config);

    this.#config = parsed;
    this.#factory = () => create_client(parsed);
    this.#debug = options?.debug ?? false;
  }

  get #db() {
    return (this.#client ??= this.#factory());
  }

  get #query_client(): Sql | TransactionSql {
    if (is.defined(this.#terminal)) throw this.#terminal;
    return this.#transaction_client ?? this.#db;
  }

  /**
   * The raw postgres.js client backed by this instance's pool.
   *
   * Transactions started with `client.begin()` reject if their connection is
   * lost. This reports lock loss but does not cancel work already running in a
   * transaction callback; callers must provide their own cancellation or
   * fencing when that distinction matters.
   */
  get client(): Sql {
    return this.#db;
  }

  async #push_value(params: unknown[], key: DataKey, value: unknown) {
    if (is.null(value)) {
      params.push(null);
      return;
    }
    if (key === "json") {
      params.push(this.#query_client.json(value as JSONValue));
      return;
    }
    // typemap.bind may be sync or async; allow both
    params.push(await typemap[key].bind(value as never));
  }

  /**
   * Creates a separately owned pool with the same endpoint and credentials.
   *
   * Pool overrides are merged with this instance's configured controls. The
   * returned database has independent Store, raw SQL, transaction, and close
   * behavior. Closing either instance does not close the other.
   */
  fork(options: ForkOptions = {}) {
    const parsed = fork_schema.parse(options);
    return new PostgreSQL({
      ...this.#config,
      pool: { ...this.#config.pool, ...parsed.pool },
    }, { debug: this.#debug });
  }

  async #sql<Out = unknown>(
    q: string,
    params?: unknown[],
    client: Sql | TransactionSql = this.#query_client,
  ) {
    if (is.defined(this.#terminal)) throw this.#terminal;
    return await client.unsafe(q, params as UnsafeParams) as Out;
  }

  async #capture(name: string, query: string, params?: unknown[]) {
    if (!this.#debug) return;

    // Keep stored query exactly as executed (like SQLite)
    // but EXPLAIN must not end with a semicolon.
    const explain_target = query.trim().replace(/;+\s*$/, "");

    const rows = await this.#sql<ExplainRow[]>(
      `EXPLAIN ${explain_target}`,
      params,
    );

    const plans = rows.map(r => r["QUERY PLAN"]);

    this.#explain[name] = { query, plans };
  }

  /** Closes only this instance's pool after its pending queries finish. */
  async close() {
    await this.#db.end();
  }

  /**
   * Keeps a postgres.js transaction callback and its pinned connection alive
   * until explicit commit or rollback. `lock()` uses `FOR NO KEY UPDATE`, which
   * blocks competing row writers while permitting foreign-key key-share locks.
   */
  transaction() {
    return base.transaction.start(this, async () => {
      let finish!: () => void;
      let cancel!: (reason: unknown) => void;
      const completion = new Promise<void>((resolve, reject) => {
        finish = resolve;
        cancel = reject;
      });
      let opened!: (client: TransactionSql) => void;
      let failed!: (reason: unknown) => void;
      const opening = new Promise<TransactionSql>((resolve, reject) => {
        opened = resolve;
        failed = reject;
      });
      const rollback = Symbol("rollback");
      const executor = new PostgreSQL(this.#config, { debug: this.#debug });
      executor.#client = this.#db;
      const running = this.#db.begin(async client => {
        opened(client);
        await completion;
      });
      const outcome = running.then(
        () => ({ ok: true as const }),
        error => ({ error, ok: false as const }),
      );
      let terminal: Awaited<typeof outcome> | undefined;
      void outcome.then(result => {
        terminal = result;
        if (!result.ok) {
          failed(result.error);
          executor.#terminal = result.error;
        }
      });
      const client = await opening;
      executor.#transaction_client = client;
      if (is.defined(terminal) && !terminal.ok) {
        executor.#terminal = terminal.error;
      }
      let settled = false;

      return {
        executor,
        commit: async () => {
          if (is.defined(terminal) && !terminal.ok) {
            settled = true;
            throw terminal.error;
          }
          if (!settled) {
            settled = true;
            finish();
          }
          const result = await outcome;
          if (!result.ok) throw result.error;
        },
        rollback: async () => {
          if (!settled) {
            settled = true;
            if (is.defined(terminal)) return;
            cancel(rollback);
            const result = await outcome;
            if (!result.ok && result.error !== rollback) throw result.error;
            return;
          }
          // A failed commit has already ended postgres.js's transaction and
          // released its connection. Core still invokes rollback for cleanup.
          await outcome;
        },
      };
    });
  }

  async lock(as: As, args: ReadArgs) {
    assert.dict(args.where);
    this.#explain = {};

    if (!base.withed(args)) return this.#read_locked(as, args);

    const fields = base.expand(as, args.fields, args.with);
    const rows = await this.#read_locked(as, { ...args, fields });
    const out = rows.map(row => base.project(row, args.fields));
    for (const [table, relation] of Object.entries(args.with)) {
      await this.#attach_relation(as, { rows, out, table, relation });
    }
    return out;
  }

  get explain() {
    return this.#explain;
  }

  async #where(as: As, where: DataDict, index = 1, alias?: string) {
    const keys = Object.keys(where);
    if (keys.length === 0) return { WHERE: "", params: [], next_index: index };

    const parts: string[] = [];
    const params: unknown[] = [];
    const aliased = is.defined(alias);
    let i = index;

    for (const field of keys) {
      const raw = where[field];
      const datatype = as.types[field];
      const base = aliased ? `${alias}.${quote(field)}` : quote(field);

      if (is.null(raw)) {
        parts.push(`${base} IS NULL`);
        continue;
      }

      // operator object
      if (is.dict(raw)) {
        const ops = Object.entries(raw);
        if (ops.length === 0) throw E.operator_empty(field);

        for (const [op, op_value] of ops) {
          const is_in = op === "$in";
          const placeholder = is_in ? "" : `$${i++}`;

          // bigint comparisons must be numeric, regardless of storage.
          const numeric = is_bigint_key(datatype);
          const lhs = numeric ? `(${base})::numeric` : base;
          const rhs = numeric ? `${placeholder}::numeric` : placeholder;

          switch (op) {
            case "$like":
              parts.push(`${base} LIKE ${placeholder}`);
              await this.#push_value(params, datatype, op_value);
              break;
            case "$ilike":
              parts.push(`${base} ILIKE ${placeholder}`);
              await this.#push_value(params, datatype, op_value);
              break;
            case "$ne":
              parts.push(`${lhs} != ${rhs}`);
              await this.#push_value(params, datatype, op_value);
              break;
            case "$gt":
            case "$gte":
            case "$lt":
            case "$lte":
            case "$after":
            case "$before": {
              const sql_op = sql.OPS[op];
              parts.push(`${lhs} ${sql_op} ${rhs}`);
              await this.#push_value(params, datatype, op_value);
              break;
            }
            case "$in": {
              const arr = op_value as unknown[];
              const placeholders: string[] = [];
              for (const v of arr) {
                const p = `$${i++}`;
                placeholders.push(numeric ? `${p}::numeric` : p);
                await this.#push_value(params, datatype, v);
              }
              const in_lhs = numeric ? `(${base})::numeric` : base;
              parts.push(`${in_lhs} IN (${placeholders.join(", ")})`);
              break;
            }
            default:
              throw E.operator_unknown(field, op);
          }
        }

        continue;
      }

      // scalar equality
      const placeholder = ph(i++, datatype);
      parts.push(`${base} = ${placeholder}`);
      await this.#push_value(params, datatype, raw);
    }

    return {
      WHERE: `WHERE ${parts.join(" AND ")}`,
      params,
      next_index: i,
    };
  }

  get schema(): Schema {
    return {
      create: async (table, pk, types) => {
        const columns: string[] = [];
        for (const [key, value] of Object.entries(types)) {
          const column_type = get_column(value);
          const column = quote(key);
          if (key === pk.name) {
            const is_int = ["INTEGER", "BIGINT"].includes(column_type);
            if (pk.generate && is_int) {
              const serial = column_type === "BIGINT" ? "BIGSERIAL" : "SERIAL";
              columns.push(`${column} ${serial} PRIMARY KEY`);
            } else {
              columns.push(`${column} ${column_type} PRIMARY KEY`);
            }
          } else {
            columns.push(`${column} ${column_type}`);
          }
        }

        await this.#sql(Q`CREATE TABLE IF NOT EXISTS ${table} (${columns})`);
        await this.#ensure_sequences();
      },

      delete: async table => {
        await this.#sql(Q`DROP TABLE IF EXISTS ${table}`);
        await this.#ensure_sequences();
        await this.#sql(`DELETE FROM "__primate_sequences"
          WHERE LEFT("id", LENGTH($1)) = $1`, [`${table}.`]);
      },

      introspect: async table => {
        const exists = await this.#sql<{ exists: boolean }[]>(`
        SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public'
          AND table_name = $1
        ) AS exists
        `, [table]);

        if (!exists[0].exists) return null;

        const rows = await this.#sql<IntrospectRow[]>(`
        SELECT column_name, data_type, numeric_precision, numeric_scale
        FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = $1
        `, [table]);

        const result: Dict<DataKey[]> = {};
        for (const row of rows) {
          const candidates = columns_to_types(row);
          if (candidates.length > 0) result[row.column_name] = candidates;
        }
        return result;
      },

      alter: async (table, diff) => {
        // check table exists
        const existing = await this.schema.introspect(table);
        if (is.null(existing)) throw E.table_not_found(table);

        const parts: string[] = [];

        for (const [from, to] of diff.rename) {
          parts.push(`RENAME COLUMN ${quote(from)} TO ${quote(to)}`);
        }
        for (const field of diff.drop) {
          parts.push(`DROP COLUMN ${quote(field)}`);
        }
        for (const [field, type] of Object.entries(diff.add)) {
          parts.push(`ADD COLUMN ${quote(field)} ${get_column(type)}`);
        }

        if (parts.length === 0) return;

        // PostgreSQL supports multiple ALTER TABLE operations in one statement
        await this.#sql(Q`ALTER TABLE ${table} ${[parts.join(", ")]}`);
        await this.#ensure_sequences();
        for (const [from, to] of diff.rename) {
          await this.#sql(`UPDATE "__primate_sequences" SET "id" = $1
            WHERE "id" = $2`, [`${table}.${to}`, `${table}.${from}`]);
        }
        for (const field of diff.drop) {
          await this.#sql(`DELETE FROM "__primate_sequences"
            WHERE "id" = $1`, [`${table}.${field}`]);
        }
      },
    };
  }

  async #generate_pk(
    pk: NonNullable<PK>,
    as: As,
    client: Sql | TransactionSql = this.#query_client,
  ) {
    const type = as.types[pk];

    if (base.is_uuid_type(type)) return base.generate_uuid(type);

    if (base.BIGINT_STRING_TYPES.includes(type)) {
      const q = Q`SELECT MAX((${pk})::numeric)::text AS v FROM ${as.table}`;
      const rows = await this.#sql<{ v: PK }[]>(q, undefined, client);
      return !is.null(rows[0]?.v) ? BigInt(rows[0].v) + 1n : 1n;
    }

    throw "unreachable";
  }

  #create(as: As, record: Dict) {
    const fields = Object.keys(record);
    return [
      fields.map(quote),
      fields.map((field, i) => ph(i + 1, as.types[field])),
    ];
  }

  async #create_params(as: As, record: Dict) {
    const fields = Object.keys(record);
    const params: unknown[] = [];
    for (const field of fields) {
      await this.#push_value(params, as.types[field], record[field]);
    }
    return params;
  }

  async #ensure_sequences(client: Sql | TransactionSql = this.#query_client) {
    await this.#sql(`CREATE TABLE IF NOT EXISTS "__primate_sequences" (
      "id" TEXT PRIMARY KEY, "value" NUMERIC(39, 0) NOT NULL
    )`, undefined, client);
  }

  async sequence(as: As, records: readonly Dict[]): Promise<Dict[]> {
    if ((as.sequences?.length ?? 0) === 0) return records.map(r => ({ ...r }));
    const allocate = async (transaction: Sql | TransactionSql) => {
      await this.#ensure_sequences(transaction);
      let prepared = records.map(record => ({ ...record }));
      for (const field of as.sequences!) {
        const id = `${as.table}.${field}`;
        await this.#sql(`INSERT INTO "__primate_sequences" ("id", "value")
          SELECT $1, COALESCE(MAX((${quote(field)})::numeric), 0)
          FROM ${quote(as.table)} ON CONFLICT ("id") DO NOTHING`,
        [id], transaction);
        const rows = await this.#sql<{ value: string }[]>(
          `SELECT "value"::text AS value FROM "__primate_sequences"
           WHERE "id" = $1 FOR UPDATE`, [id], transaction);
        const allocated = base.sequence(
          prepared, field, as.types[field], BigInt(rows[0].value),
        );
        if (allocated.exhausted) throw E.sequence_exhausted(as.table, field);
        await this.#sql(
          `UPDATE "__primate_sequences" SET "value" = $2 WHERE "id" = $1`,
          [id, allocated.high.toString()], transaction,
        );
        prepared = allocated.prepared;
      }
      return prepared;
    };
    if (is.defined(this.#transaction_client)) {
      return await allocate(this.#query_client);
    }
    return await this.#db.begin(allocate) as Dict[];
  }

  async create<O extends Dict>(as: As, record: Dict): Promise<O> {
    assert.dict(record);

    const pk = as.pk;
    const has_values = Object.keys(record).length > 0;
    const table = as.table;

    // PK provided or none defined, simple insert
    if (is.null(pk) || pk in record) {
      if (!has_values) {
        await this.#sql(Q`INSERT INTO ${table} DEFAULT VALUES`);
        return record as O;
      }

      const [keys, values] = this.#create(as, record);
      const params = await this.#create_params(as, record);
      const q = Q`INSERT INTO ${table} (${keys}) VALUES (${values})`;
      await this.#sql(q, params);
      return record as O;
    }

    // PK missing
    if (as.generate_pk === false) throw E.pk_required(pk);

    const type = as.types[pk];

    // integer types, use RETURNING
    if (!is_bigint_key(type) && !base.is_uuid_type(type)) {
      const [keys, values] = this.#create(as, record);
      const params = await this.#create_params(as, record);
      const q = has_values
        ? Q`INSERT INTO ${table} (${keys}) VALUES (${values}) RETURNING ${pk}`
        : Q`INSERT INTO ${table} DEFAULT VALUES RETURNING ${pk}`;
      const rows = await this.#sql<Dict[]>(q, params);
      const pk_value = unbind_value(type, rows[0][pk]);
      return { ...record, [pk]: pk_value } as O;
    }

    // string or bigint, generate manually
    const pk_value = await this.#generate_pk(pk, as);
    const to_insert = { ...record, [pk]: pk_value };
    const [keys, values] = this.#create(as, to_insert);
    const params = await this.#create_params(as, to_insert);
    const q = Q`INSERT INTO ${table} (${keys}) VALUES (${values})`;
    await this.#sql(q, params);
    return to_insert as O;
  }

  async createMany<O extends Dict>(
    as: As,
    records: readonly Dict[],
  ): Promise<O[]> {
    if (records.length === 0) return [];
    for (const record of records) assert.dict(record);

    const pk = as.pk;
    const generated_bigint = !is.null(pk) &&
      base.BIGINT_STRING_TYPES.includes(as.types[pk]) &&
      records.some(record => !(pk in record));
    const generated_client_keys = !is.null(pk)
      ? records.filter(record => !(pk in record) && (
        base.is_uuid_type(as.types[pk]) ||
        base.BIGINT_STRING_TYPES.includes(as.types[pk])
      )).length
      : 0;
    const parameter_count = records.reduce(
      (count, record) => count + Object.keys(record).length,
      generated_client_keys,
    );
    const limit = 65_535;
    if (parameter_count > limit) {
      throw E.batch_parameters_exceeded(limit, parameter_count);
    }

    if (generated_bigint) {
      if (is.defined(this.#transaction_client)) {
        const transaction = this.#query_client as TransactionSql;
        await transaction.unsafe(
          `LOCK TABLE ${quote(as.table)} IN EXCLUSIVE MODE`,
        );
        return await this.#create_many<O>(
          as, records, transaction,
        );
      }
      return await this.#db.begin(async transaction => {
        await transaction.unsafe(
          `LOCK TABLE ${quote(as.table)} IN EXCLUSIVE MODE`,
        );
        return await this.#create_many<O>(as, records, transaction);
      }) as O[];
    }
    return await this.#create_many<O>(as, records, this.#query_client);
  }

  async #create_many<O extends Dict>(
    as: As,
    records: readonly Dict[],
    client: Sql | TransactionSql,
  ): Promise<O[]> {

    const pk = as.pk;
    const prepared: Dict[] = [];
    let database_generated = false;
    let generated_bigint: bigint | undefined;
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
          ? await this.#generate_pk(pk, as, client) as bigint
          : generated_bigint + 1n;
        prepared.push({ ...record, [pk]: generated_bigint });
      } else {
        database_generated = true;
        prepared.push(record);
      }
    }

    const fields = Object.keys(as.types).filter(field =>
      prepared.some(record => field in record) ||
      database_generated && field === pk,
    );
    const params: unknown[] = [];
    const values: string[] = [];
    for (const record of prepared) {
      const row: string[] = [];
      for (const field of fields) {
        if (!(field in record)) {
          row.push("DEFAULT");
          continue;
        }
        await this.#push_value(params, as.types[field], record[field]);
        row.push(ph(params.length, as.types[field]));
      }
      values.push(`(${row.join(", ")})`);
    }
    const table = quote(as.table);
    const columns = fields.map(quote).join(", ");
    const returning = database_generated ? ` RETURNING ${quote(pk!)}` : "";
    const query = `INSERT INTO ${table} (${columns}) VALUES ${
      values.join(", ")
    }${returning}`;
    if (this.#debug) this.#explain[as.table] = { query, plans: [] };
    const rows = await this.#sql<Dict[]>(query, params, client);
    if (!database_generated) return prepared as O[];

    const type = as.types[pk!];
    return prepared.map((record, index) => pk! in record
      ? record as O
      : { ...record, [pk!]: unbind_value(type, rows[index][pk!]) } as O);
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
    offset?: number;
    sort?: Sort;
    with?: With;
  }): Promise<Dict[]>;
  async read(
    as: As,
    args: {
      count?: true;
      where: DataDict;
      fields?: string[];
      limit?: number;
      sort?: Sort;
      with?: With;
    },
  ) {
    assert.dict(args.where);

    this.#explain = {};

    if (args.count === true) return this.#count(as, args.where);

    if (base.withed(args)) {
      return sql.joinable(as, args.with)
        ? this.#read_joined(as, args)
        : this.#read_phased(as, args);
    }

    return this.#read(as, args);
  }

  async #count(as: As, where: DataDict) {
    const { WHERE, params } = await this.#where(as, where);
    const q = `SELECT COUNT(*)::text AS n FROM ${quote(as.table)} ${WHERE}`;
    const rows = await this.#sql<{ n: string }[]>(q, params);
    await this.#capture(as.table, q, params);

    return Number(rows[0]?.n ?? 0);
  }

  async #base_query(as: As, args: {
    fields?: string[];
    where: DataDict;
    sort?: Sort;
    limit?: number;
    offset?: number;
  }): Promise<{ query: string; params: unknown[] }> {
    const { fields } = args;
    const SELECT = is.defined(fields) ? fields.map(quote).join(", ") : "*";
    const table = quote(as.table);
    const { WHERE, params } = await this.#where(as, args.where);
    const ORDER_BY = order_by(as.types, args.sort);
    const LIMIT = sql.limit(args.limit);
    const OFFSET = is.defined(args.offset) ? ` OFFSET ${args.offset}` : "";
    return {
      query: `SELECT ${SELECT} FROM ${table} ${WHERE}${ORDER_BY}${LIMIT}${OFFSET}`,
      params,
    };
  }

  async #read_joined(as: As, args: ReadRelationsArgs): Promise<Dict[]> {
    if (is.null(as.pk)) throw E.relation_requires_pk("parent");

    const [[, relation]] = Object.entries(args.with);
    if (is.null(relation.as.pk)) throw E.relation_requires_pk("target");

    const aliases = sql.aliases([as.table, relation.as.table]);
    const alias = aliases[as.table];
    const r_alias = aliases[relation.as.table];

    const fields = base.fields(args.fields, as.pk) ?? Object.keys(as.types);
    const r_fields = base.fields(relation.fields, relation.fk, relation.as.pk)
      ?? Object.keys(relation.as.types);

    const SELECT = [
      ...fields.map(f => `${alias}.${quote(f)} AS ${alias}_${f}`),
      ...r_fields.map(f => `${r_alias}.${quote(f)} AS ${r_alias}_${f}`),
    ].join(", ");

    const { query, params } = await this.#base_query(as, { ...args, fields });
    const JOIN = `LEFT JOIN ${quote(relation.as.table)} ${r_alias}
      ON ${r_alias}.${quote(relation.fk)} = ${alias}.${quote(as.pk)}`;
    const q = `SELECT ${SELECT} FROM (${query}) ${alias}
      ${JOIN}${order_by(as.types, args.sort, alias)}`;

    const rows = await this.#sql<Dict[]>(q, params);
    await this.#capture(as.table, q, params);

    return sql.nest(as, { rows, aliases }, args, unbind_value);
  }

  async #read(as: As, args: ReadArgs) {
    const { query, params } = await this.#base_query(as, args);
    const rows = await this.#sql<Dict[]>(query, params);
    await this.#capture(as.table, query, params);
    return rows.map(r => unbind(as.types, r));
  }

  async #read_locked(as: As, args: ReadArgs) {
    const { query, params } = await this.#base_query(as, args);
    const locked = `${query} FOR NO KEY UPDATE`;
    const rows = await this.#sql<Dict[]>(locked, params);
    await this.#capture(as.table, locked, params);
    return rows.map(r => unbind(as.types, r));
  }

  async #read_phased(as: As, args: ReadRelationsArgs) {
    const fields = base.expand(as, args.fields, args.with);
    const rows = await this.#read(as, { ...args, fields });
    const out = rows.map(row => base.project(row, args.fields));

    for (const [table, relation] of Object.entries(args.with)) {
      await this.#attach_relation(as, { rows, out, table, relation });
    }

    return out;
  }

  async #attach_relation(
    as: As,
    args: {
      rows: Dict[];
      out: Dict[];
      table: string;
      relation: NonNullable<With[string]>;
    },
  ) {
    const relation = args.relation;

    const by = relation.reverse === true ? relation.as.pk : relation.fk;
    if (is.null(by)) throw E.relation_requires_pk("target");

    const parent_by = relation.reverse === true ? relation.fk : as.pk;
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
      if (is.null(key)) continue;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(row);
    }

    for (let i = 0; i < args.out.length; i++) {
      const join_value = args.rows[i][parent_by];

      if (is.nullish(join_value)) {
        args.out[i][args.table] = is_many ? [] : null;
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
  }): Promise<Dict[]> {
    const per_parent = args.kind === "one" ? 1 : args.limit;

    // build WHERE, excluding the IN clause
    const { WHERE: _where, params: where_params, next_index } =
      await this.#where(args.as, args.where);
    const where_part = _where.length > 0 ? _where.slice("WHERE ".length) : "";

    // build IN (...) placeholders and binds
    const datatype = args.as.types[args.by];
    const numeric = is_bigint_key(datatype);

    let next_i = next_index;
    const in_placeholders: string[] = [];
    const in_params: unknown[] = [];

    for (const v of args.join_values) {
      const ph = `$${next_i++}`;
      in_placeholders.push(numeric ? `${ph}::numeric` : ph);
      await this.#push_value(in_params, datatype, v);
    }

    const lhs = numeric ? `(${quote(args.by)})::numeric` : quote(args.by);
    const in_part = `${lhs} IN (${in_placeholders.join(", ")})`;

    const WHERE = is.text(where_part)
      ? `WHERE (${where_part}) AND (${in_part})`
      : `WHERE ${in_part}`;

    // SELECT fields, must include `by` for grouping
    const all_columns = Object.keys(args.as.types);
    const fields = is.defined(args.fields) && is.uint(args.fields.length)
      ? args.fields
      : all_columns;
    const select_fields = [...new Set([...fields, args.by])];
    const SELECT = select_fields.map(quote).join(", ");

    // relation sort, used both for row_number ranking and final ordering
    const user_order = relation_order(args.as.types, args.sort);
    const base_order = numeric
      ? `(${quote(args.by)})::numeric ASC`
      : `${quote(args.by)} ASC`;

    const ORDER_BY = is.text(user_order)
      ? ` ORDER BY ${base_order}, ${user_order}`
      : ` ORDER BY ${base_order}`;

    let q: string;

    const table = quote(args.as.table);

    if (is.defined(per_parent)) {
      const rn_order = is.text(user_order) ? ` ORDER BY ${user_order}` : "";

      q = `
        WITH ranked AS (
          SELECT
            ${SELECT},
            ROW_NUMBER() OVER (
              PARTITION BY ${numeric ? Q`(${args.by})::numeric` : Q`${args.by}`}
              ${rn_order}
            ) AS __rn
          FROM ${table}
          ${WHERE}
        )
        SELECT ${SELECT}
        FROM ranked
        WHERE __rn <= ${per_parent}
        ${ORDER_BY}
      `;
    } else {
      q = `SELECT ${SELECT} FROM ${table} ${WHERE}${ORDER_BY}`;
    }

    const params = [...where_params, ...in_params];
    const rows = await this.#sql<Dict[]>(q, params);
    await this.#capture(args.as.table, q, params);
    return rows.map(r => unbind(args.as.types, r));
  }

  async update(as: As, args: { set: DataDict; where: DataDict }) {
    assert.nonempty(args.set);
    assert.dict(args.where);

    const set_keys = Object.keys(args.set);
    const set_parts: string[] = [];
    const set_params: unknown[] = [];
    let i = 1;

    for (const k of set_keys) {
      const placeholder = ph(i++, as.types[k]);
      set_parts.push(`${quote(k)} = ${placeholder}`);
      await this.#push_value(set_params, as.types[k], args.set[k]);
    }

    const SET = `SET ${set_parts.join(", ")}`;
    const { WHERE, params } = await this.#where(as, args.where, i);

    const q = `UPDATE ${quote(as.table)} ${SET} ${WHERE} RETURNING 1`;
    const rows = await this.#sql<unknown[]>(q, [...set_params, ...params]);
    return rows.length;
  }

  async delete(as: As, args: { where: DataDict }) {
    assert.nonempty(args.where);

    const { WHERE, params } = await this.#where(as, args.where);
    const q = `DELETE FROM ${quote(as.table)} ${WHERE} RETURNING 1`;
    const rows = await this.#sql<unknown[]>(q, params);
    return rows.length;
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
    const options = is.string(request) ? { query: request } : request;
    const values: unknown[] = [];
    const indexes = new Map<string, number>();
    const query = base.replace_sql_parameters(
      options.query,
      options.params,
      name => {
        if (!indexes.has(name)) {
          indexes.set(name, values.length + 1);
          values.push(options.params![name]);
        }
        return `$${indexes.get(name)}`;
      },
    );
    const rows = await this.#sql<Dict[]>(query, values);
    return is.defined(options.output) ? options.output.parse(rows) : undefined;
  }
}
