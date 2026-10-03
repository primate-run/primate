import typemap from "#typemap";
import type {
  As,
  CheckPlaceholders,
  DataDict,
  ExtractPlaceholders,
  ForkableDB, ForkOptions, PK, PoolOptions, ReadArgs, ReadRelationsArgs,
  Schema,
  Sort,
  SQLDB,
  Types, With,
} from "@primate/core/db";
import base from "@primate/core/db";
import E from "@primate/core/db/errors";
import sql from "@primate/core/db/sql";
import assert from "@rcompat/assert";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";
import type { DataKey, ObjectType, Parsed, Storable } from "pema";
import p from "pema";
import type { Sql } from "postgres";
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
const PLACEHOLDER_RE = /(?<!:):(\w+)/g;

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

function bind_value(key: DataKey, value: unknown) {
  if (is.null(value)) return null;
  // typemap.bind may be sync or async; allow both
  return typemap[key].bind(value as never);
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

  async #sql<Out = unknown>(q: string, params?: unknown[]) {
    return await this.#db.unsafe(q, params as UnsafeParams) as Out;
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
              params.push(await bind_value(datatype, op_value));
              break;
            case "$ilike":
              parts.push(`${base} ILIKE ${placeholder}`);
              params.push(await bind_value(datatype, op_value));
              break;
            case "$ne":
              parts.push(`${lhs} != ${rhs}`);
              params.push(await bind_value(datatype, op_value));
              break;
            case "$gt":
            case "$gte":
            case "$lt":
            case "$lte":
            case "$after":
            case "$before": {
              const sql_op = sql.OPS[op];
              parts.push(`${lhs} ${sql_op} ${rhs}`);
              params.push(await bind_value(datatype, op_value));
              break;
            }
            case "$in": {
              const arr = op_value as unknown[];
              const placeholders: string[] = [];
              for (const v of arr) {
                const p = `$${i++}`;
                placeholders.push(numeric ? `${p}::numeric` : p);
                params.push(await bind_value(datatype, v));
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
      params.push(await bind_value(datatype, raw));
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
      },

      delete: async table => {
        await this.#sql(Q`DROP TABLE IF EXISTS ${table}`);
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
      },
    };
  }

  async #generate_pk(pk: NonNullable<PK>, as: As) {
    const type = as.types[pk];

    if (base.is_uuid_type(type)) return base.generate_uuid(type);

    if (base.BIGINT_STRING_TYPES.includes(type)) {
      const q = Q`SELECT MAX((${pk})::numeric)::text AS v FROM ${as.table}`;
      const rows = await this.#sql<{ v: PK }[]>(q);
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
      params.push(await bind_value(as.types[field], record[field]));
    }
    return params;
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
      in_params.push(await bind_value(datatype, v));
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
      set_params.push(await bind_value(as.types[k], args.set[k]));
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

  sql<
    Q extends string,
    I extends ObjectType<{
      [K in ExtractPlaceholders<Q>]: Parsed<unknown>
    }> | undefined,
    O extends Parsed<unknown> | undefined,
  >(options: {
    input?: I extends ObjectType<any> ? CheckPlaceholders<I, Q> : I;
    query: Q;
    output?: O;
  }):
    (args: I extends ObjectType<any> ? I["infer"] : void)
      => Promise<O extends Parsed<unknown> ? O["infer"] : void> {
    if (is.defined(options.input)) {
      const placeholders = new Set(
        [...options.query.matchAll(PLACEHOLDER_RE)].map(m => m[1]),
      );
      const input_keys = new Set(Object.keys(options.input.properties));
      for (const key of input_keys) {
        if (!placeholders.has(key)) throw E.sql_placeholder_missing(key);
      }
      for (const key of placeholders) {
        if (!input_keys.has(key)) throw E.sql_input_missing(key);
      }
    }
    return async args => {
      const params: unknown[] = [];
      const name_to_index = new Map<string, number>();
      let query: string = options.query;
      if (is.defined(options.input)) {
        const input = options.input.parse(args);
        const types = Object.fromEntries(
          Object.entries(options.input.properties)
            .map(([k, v]) => [k, (v as Storable).datatype]),
        );
        query = options.query.replace(PLACEHOLDER_RE, (_, name) => {
          if (!name_to_index.has(name)) {
            name_to_index.set(name, params.length + 1);
            params.push(bind_value(types[name], (input as Dict)[name]));
          }
          return `$${name_to_index.get(name)}`;
        });
      }

      const rows = await this.#sql<Dict[]>(query, params);
      return (is.defined(options.output)
        ? options.output.parse(rows)
        : undefined) as never;
    };
  }
}
