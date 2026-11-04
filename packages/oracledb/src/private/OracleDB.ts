import typemap from "#typemap";
import type {
  As,
  DataDict,
  ReadArgs, ReadRelationsArgs, Schema, Sort,
  SQLOptions,
  SQLResult,
  SQLDB,
  Types, With,
} from "@primate/core/db";
import base from "@primate/core/db";
import E from "@primate/core/db/errors";
import sql from "@primate/core/db/sql";
import assert from "@rcompat/assert";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";
import oracledb from "oracledb";
import type { DataKey, Parsed } from "pema";
import p from "pema";

const VALID_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function quote(name: string) {
  if (!VALID_IDENTIFIER.test(name)) throw E.identifier_invalid(name);
  return `"${name.toUpperCase()}"`;
}

function get_column(key: DataKey) {
  return typemap[key].column;
}

async function bind_value(key: DataKey, value: unknown) {
  if (is.null(value)) return null;

  return typemap[key].bind(value as never);
}

function order_by(sort?: Sort) {
  if (is.undefined(sort)) return "";
  const entries = Object.entries(sort);
  if (entries.length === 0) return "";

  return ` ORDER BY ${entries.map(([k, dir]) => {
    const direction = dir.toLowerCase() === "desc" ? "DESC" : "ASC";
    return `${quote(k)} ${direction}`;
  }).join(", ")}`;
}

interface IntrospectRow {
  column_name: string;
  data_type: string;
  data_length: number | null;
  char_length: number | null;
  data_precision: string | null;
  data_scale: string | null;
}

function columns_to_types(row: IntrospectRow): DataKey[] {
  const data_type = row.data_type.toUpperCase();
  const char_length = Number(row.char_length ?? row.data_length ?? 0);
  const precision = is.null(row.data_precision)
    ? null
    : Number(row.data_precision);
  const scale = is.null(row.data_scale) ? 0 : Number(row.data_scale);

  if (data_type === "BLOB") return ["blob"];
  if (data_type === "BOOLEAN") return ["boolean"];
  if (data_type === "BINARY_FLOAT") return ["f32"];
  if (data_type === "BINARY_DOUBLE") return ["f64"];
  if (data_type === "JSON") return ["json"];

  if (data_type.startsWith("TIMESTAMP")) return ["datetime"];

  if (data_type === "VARCHAR2") {
    if (char_length === 36) return base.UUID_TYPES;
    if (char_length === 40) return ["i128", "u128"];
    if (char_length === 4000) return ["string", "time", "url"];
    return ["string"];
  }

  if (data_type === "NUMBER" && scale === 0) {
    if (precision === 3) return ["i8", "u8"];
    if (precision === 5) return ["i16", "u16"];
    if (precision === 10) return ["i32", "u32"];
    if (precision === 20) return ["i64", "u64"];
  }

  return [];
}

function limit(n?: number) {
  return is.defined(n) ? ` FETCH FIRST ${n} ROWS ONLY` : "";
}

function unbind_value(key: DataKey, value: unknown) {
  return typemap[key].unbind(value as never);
}

function unbind(types: Types, row: Dict) {
  return sql.unbind<ReturnType<typeof unbind_value>>(types, row, unbind_value);
}

const schema = p({
  host: p.string.default("localhost"),
  port: p.uint.port().default(1521),
  database: p.string,
  username: p.string.optional(),
  password: p.string.optional(),
});

export default class OracleDB implements SQLDB<oracledb.Connection> {
  static config: typeof schema.input;

  #connection?: oracledb.Connection;
  #config: typeof schema.infer;
  #debug = false;
  #explain: Dict<{ query: string }> = {};
  #scoped = false;

  constructor(config?: typeof schema.input, options?: { debug?: boolean }) {
    this.#config = schema.parse(config);
    this.#debug = options?.debug ?? false;
  }

  get client() {
    return this.#connection!;
  }

  async #open() {
    const { username, password, host, port, database } = this.#config;
    const connection = await oracledb.getConnection({
      user: username,
      password,
      connectString: `${host}:${port}/${database}`,
    });
    connection.callTimeout = 0;
    return connection;
  }

  async #connect() {
    return this.#connection ??= await this.#open();
  }

  #auto_commit(requested: boolean) {
    return requested && !this.#scoped;
  }

  async #sql<Out = unknown>(
    q: string,
    params: unknown[] = [],
    connection?: oracledb.Connection,
    autoCommit = false,
  ): Promise<Out> {
    const conn = connection ?? await this.#connect();

    const EXECUTE_OPTIONS = {
      outFormat: oracledb.OUT_FORMAT_OBJECT,
      // fetch NUMBER columns as strings to preserve bigint precision
      fetchTypeHandler(metadata: any) {
        if (metadata.dbType === oracledb.DB_TYPE_NUMBER) {
          return { type: oracledb.STRING };
        }
      },
    };
    const result = await conn.execute(q, params, {
      ...EXECUTE_OPTIONS,
      autoCommit: this.#auto_commit(autoCommit),
    });
    // lowercase all keys
    return (result.rows ?? []).map((row: any) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]),
      ),
    ) as Out;
  }

  async #where(as: As, where: DataDict, index = 1) {
    const keys = Object.keys(where);
    if (keys.length === 0) return { WHERE: "", params: [], next_index: index };

    const parts: string[] = [];
    const params: unknown[] = [];
    let i = index;

    for (const field of keys) {
      const raw = where[field];
      const datatype = as.types[field];
      const column = quote(field);

      if (is.null(raw)) {
        parts.push(`${column} IS NULL`);
        continue;
      }

      if (is.dict(raw)) {
        const ops = Object.entries(raw);
        if (ops.length === 0) throw E.operator_empty(field);

        for (const [op, op_value] of ops) {
          const placeholder = op === "$in" ? "" : `:${i++}`;

          switch (op) {
            case "$like":
              parts.push(`${column} LIKE ${placeholder} ESCAPE '\\'`);
              params.push(await bind_value(datatype, op_value));
              break;
            case "$ilike":
              parts.push(`UPPER(${column}) LIKE UPPER(${placeholder}) ESCAPE '\\'`);
              params.push(await bind_value(datatype, op_value));
              break;
            case "$ne":
              parts.push(`${column} != ${placeholder}`);
              params.push(await bind_value(datatype, op_value));
              break;
            case "$gt":
            case "$gte":
            case "$lt":
            case "$lte":
            case "$after":
            case "$before": {
              const sql_op = sql.OPS[op];
              parts.push(`${column} ${sql_op} ${placeholder}`);
              params.push(await bind_value(datatype, op_value));
              break;
            }
            case "$in": {
              const array = op_value as unknown[];
              const placeholders: string[] = [];
              for (const value of array) {
                placeholders.push(`:${i++}`);
                params.push(await bind_value(datatype, value));
              }
              parts.push(`${column} IN (${placeholders.join(", ")})`);
              break;
            }
            default:
              throw E.operator_unknown(field, op);
          }
        }
        continue;
      }

      parts.push(`${column} = :${i++}`);
      params.push(await bind_value(datatype, raw));
    }

    return {
      WHERE: `WHERE ${parts.join(" AND ")}`,
      params,
      next_index: i,
    };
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
    const ORDER_BY = order_by(args.sort);
    const OFFSET = is.defined(args.offset) ? ` OFFSET ${args.offset} ROWS` : "";
    const LIMIT = is.defined(args.limit)
      ? `${OFFSET} FETCH FIRST ${args.limit} ROWS ONLY`
      : "";
    return {
      query: `SELECT ${SELECT} FROM ${table} ${WHERE}${ORDER_BY}${LIMIT}`,
      params,
    };
  }

  async #read(as: As, args: ReadArgs) {
    const { query, params } = await this.#base_query(as, args);
    const rows = await this.#sql<Dict[]>(query, params);
    return rows.map(r => unbind(as.types, r));
  }

  async #read_locked(as: As, args: ReadArgs) {
    const { query, params } = await this.#base_query(as, args);
    const rows = await this.#sql<Dict[]>(`${query} FOR UPDATE`, params);
    return rows.map(r => unbind(as.types, r));
  }

  async #count(as: As, where: DataDict) {
    const { WHERE, params } = await this.#where(as, where);
    const q = `SELECT COUNT(*) AS n FROM ${quote(as.table)} ${WHERE}`;
    const rows = await this.#sql<{ n: number }[]>(q, params);
    return Number(rows[0]?.n ?? 0);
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
    const q = `SELECT ${SELECT} FROM (${query}) ${alias} ${JOIN}`;

    const rows = await this.#sql<Dict[]>(q, params);
    return sql.nest(as, { rows, aliases }, args, unbind_value);
  }

  async #read_phased(as: As, args: ReadRelationsArgs): Promise<Dict[]> {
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

      if (is.null(join_value)) {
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

    const { WHERE: _where, params: where_params, next_index } =
      await this.#where(args.as, args.where);
    const where_part = _where.length > 0 ? _where.slice("WHERE ".length) : "";

    const datatype = args.as.types[args.by];

    let next_i = next_index;
    const in_placeholders: string[] = [];
    const in_params: unknown[] = [];

    for (const v of args.join_values) {
      in_placeholders.push(`:${next_i++}`);
      in_params.push(await bind_value(datatype, v));
    }

    const in_part = `${quote(args.by)} IN (${in_placeholders.join(", ")})`;
    const WHERE = is.text(where_part)
      ? `WHERE (${where_part}) AND (${in_part})`
      : `WHERE ${in_part}`;

    const all_columns = Object.keys(args.as.types);
    const fields = is.defined(args.fields) && args.fields.length > 0
      ? args.fields
      : all_columns;
    const select_fields = [...new Set([...fields, args.by])];
    const SELECT = select_fields.map(quote).join(", ");

    const ORDER_BY = ` ORDER BY ${quote(args.by)} ASC${is.defined(args.sort)
      ? ", " + Object.entries(args.sort).map(([k, dir]) =>
        `${quote(k)} ${dir.toLowerCase() === "desc" ? "DESC" : "ASC"}`,
      ).join(", ")
      : ""}`;

    const table = quote(args.as.table);
    let q: string;

    if (is.defined(per_parent)) {
      const rn_order = is.defined(args.sort)
        ? Object.entries(args.sort).map(([k, dir]) =>
          `${quote(k)} ${dir.toLowerCase() === "desc" ? "DESC" : "ASC"}`,
        ).join(", ")
        : "";

      q = `SELECT ${SELECT} FROM (
        SELECT ${SELECT},
          ROW_NUMBER() OVER (
            PARTITION BY ${quote(args.by)}
            ORDER BY ${quote(args.by)}${is.text(rn_order) ? ", " + rn_order : ""}
          ) AS "__rn"
        FROM ${table}
        ${WHERE}
      )
      WHERE "__rn" <= ${per_parent}
      ${ORDER_BY}`;
    } else {
      q = `SELECT ${SELECT} FROM ${table} ${WHERE}${ORDER_BY}`;
    }

    const params = [...where_params, ...in_params];
    const rows = await this.#sql<Dict[]>(q, params);
    return rows.map(r => unbind(args.as.types, r));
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
  async read(as: As, args: any): Promise<any> {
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

  async close() {
    await this.#connection?.close();
    this.#connection = undefined;
  }

  /**
   * Pins one connection for Store data operations. Oracle schema operations
   * remain outside this scope because its DDL can commit implicitly.
   */
  transaction() {
    return base.transaction.start(this, async () => {
      const connection = await this.#open();
      const executor = new OracleDB(this.#config);
      executor.#connection = connection;
      executor.#scoped = true;
      let closed = false;

      const close = async () => {
        if (closed) return;
        await connection.close();
        closed = true;
      };

      return {
        executor,
        commit: async () => {
          await connection.commit();
          await close();
        },
        rollback: async () => {
          try {
            await connection.rollback();
          } finally {
            await close();
          }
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

  get schema(): Schema {
    return {
      create: async (table, pk, types) => {
        const columns: string[] = [];
        for (const [key, value] of Object.entries(types)) {
          const column_type = get_column(value);
          const column = quote(key);
          const c = `${column} ${column_type}`;
          if (key === pk.name) {
            const is_identity = pk.generate && column_type.startsWith("NUMBER");
            if (is_identity) {
              columns.push(`${c} GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`);
            } else {
              columns.push(`${c} PRIMARY KEY`);
            }
          } else {
            columns.push(`${c}`);
          }
        }
        await this.#sql(
          `CREATE TABLE IF NOT EXISTS ${quote(table)} (${columns.join(", ")})`,
        );
        await this.#ensure_sequences();
      },

      delete: async table => {
        await this.#sql(
          `DROP TABLE IF EXISTS ${quote(table)} CASCADE CONSTRAINTS PURGE`,
        );
        await this.#ensure_sequences();
        await this.#sql(
          `DELETE FROM ${quote("__primate_sequences")}
           WHERE SUBSTR(${quote("id")}, 1, LENGTH(:1)) = :2`,
          [`${table}.`, `${table}.`],
          undefined,
          true,
        );
      },

      introspect: async (table /*, pk? */) => {
        const exists = await this.#sql<{ n: number }[]>(
          `
        SELECT COUNT(*) AS n
        FROM USER_TABLES
        WHERE TABLE_NAME = :1
        `,
          [table.toUpperCase()],
        );

        if (Number(exists[0]?.n ?? 0) === 0) return null;

        const rows = await this.#sql<IntrospectRow[]>(
          `
        SELECT
          COLUMN_NAME,
          DATA_TYPE,
          DATA_LENGTH,
          CHAR_LENGTH,
          DATA_PRECISION,
          DATA_SCALE
        FROM USER_TAB_COLUMNS
        WHERE TABLE_NAME = :1
        ORDER BY COLUMN_ID
        `,
          [table.toUpperCase()],
        );

        const result: Dict<DataKey[]> = {};
        for (const row of rows) {
          const candidates = columns_to_types(row);
          if (candidates.length > 0) {
            result[row.column_name.toLowerCase()] = candidates;
          }
        }
        return result;
      },

      alter: async (table, diff) => {
        const existing = await this.schema.introspect(table);
        if (is.null(existing)) throw E.table_not_found(table);

        // rename first
        for (const [from, to] of diff.rename) {
          await this.#sql(
            `ALTER TABLE ${quote(table)} RENAME COLUMN ${quote(from)} TO ${quote(to)}`,
          );
          await this.#ensure_sequences();
          await this.#sql(
            `UPDATE ${quote("__primate_sequences")} SET ${quote("id")} = :1
             WHERE ${quote("id")} = :2`,
            [`${table}.${to}`, `${table}.${from}`],
            undefined,
            true,
          );
        }

        // drop next
        for (const field of diff.drop) {
          await this.#sql(
            `ALTER TABLE ${quote(table)} DROP COLUMN ${quote(field)}`,
          );
          await this.#ensure_sequences();
          await this.#sql(
            `DELETE FROM ${quote("__primate_sequences")}
             WHERE ${quote("id")} = :1`,
            [`${table}.${field}`],
            undefined,
            true,
          );
        }

        // add last
        for (const [field, type] of Object.entries(diff.add)) {
          await this.#sql(
            `ALTER TABLE ${quote(table)} ADD (${quote(field)} ${get_column(type as DataKey)})`,
          );
        }
      },
    };
  }

  async create<O extends Dict>(as: As, record: Dict): Promise<O> {
    return await this.#create<O>(as, record, true);
  }

  async #ensure_sequences(connection?: oracledb.Connection) {
    try {
      await this.#sql(
        `CREATE TABLE ${quote("__primate_sequences")} (
          ${quote("id")} VARCHAR2(255) PRIMARY KEY,
          ${quote("value")} VARCHAR2(40) NOT NULL
        )`,
        [],
        connection,
      );
    } catch (error) {
      if ((error as { errorNum?: number }).errorNum !== 955) throw error;
    }
  }

  async sequence(as: As, records: readonly Dict[]): Promise<Dict[]> {
    if ((as.sequences?.length ?? 0) === 0) return records.map(r => ({ ...r }));
    const owned = !this.#scoped;
    const connection = owned ? await this.#open() : await this.#connect();
    try {
      if (owned) await this.#ensure_sequences(connection);
      await this.#sql(
        `LOCK TABLE ${quote("__primate_sequences")} IN EXCLUSIVE MODE`,
        [],
        connection,
      );
      let prepared = records.map(record => ({ ...record }));
      for (const field of as.sequences!) {
        const id = `${as.table}.${field}`;
        const type = as.types[field];
        const column = quote(field);
        const order = type === "u128"
          ? `LENGTH(${column}) DESC, ${column} DESC`
          : `${column} DESC`;
        const maxima = await this.#sql<{ value: string }[]>(
          `SELECT ${column} AS ${quote("value")} FROM ${quote(as.table)}
           WHERE ${column} IS NOT NULL ORDER BY ${order}
           FETCH FIRST 1 ROWS ONLY`,
          [],
          connection,
        );
        const initial = maxima[0]?.value ?? "0";
        await this.#sql(
          `MERGE INTO ${quote("__primate_sequences")} target
           USING (SELECT :1 AS ${quote("id")}, :2 AS ${quote("value")}
             FROM DUAL) source
           ON (target.${quote("id")} = source.${quote("id")})
           WHEN NOT MATCHED THEN INSERT (${quote("id")}, ${quote("value")})
             VALUES (source.${quote("id")}, source.${quote("value")})`,
          [id, String(initial)],
          connection,
        );
        const rows = await this.#sql<{ value: string }[]>(
          `SELECT ${quote("value")} FROM ${quote("__primate_sequences")}
           WHERE ${quote("id")} = :1 FOR UPDATE`,
          [id],
          connection,
        );
        const allocated = base.sequence(
          prepared, field, as.types[field], BigInt(rows[0].value),
        );
        if (allocated.exhausted) throw E.sequence_exhausted(as.table, field);
        await this.#sql(
          `UPDATE ${quote("__primate_sequences")} SET ${quote("value")} = :1
           WHERE ${quote("id")} = :2`,
          [allocated.high.toString(), id],
          connection,
        );
        prepared = allocated.prepared;
      }
      if (owned) await connection.commit();
      return prepared;
    } catch (error) {
      if (owned) await connection.rollback();
      throw error;
    } finally {
      if (owned) await connection.close();
    }
  }

  async #create<O extends Dict>(
    as: As,
    record: Dict,
    autoCommit: boolean,
  ): Promise<O> {
    assert.dict(record);

    const pk = as.pk;
    const table = quote(as.table);

    // PK provided or none defined
    if (is.null(pk) || pk in record) {
      const fields = Object.keys(record);
      if (fields.length === 0) {
        await this.#sql(`INSERT INTO ${table} VALUES (DEFAULT)`, [], undefined,
          this.#auto_commit(autoCommit));
        return record as O;
      }
      const keys = fields.map(quote).join(", ");
      const values = fields.map((_, i) => `:${i + 1}`).join(", ");
      const params = await this.#create_params(as, record);
      await this.#sql(
        `INSERT INTO ${table} (${keys}) VALUES (${values})`,
        params,
        undefined,
        this.#auto_commit(autoCommit),
      );
      return record as O;
    }

    // PK missing
    if (as.generate_pk === false) throw E.pk_required(pk);

    const type = as.types[pk];

    // UUID — generate client-side
    if (base.is_uuid_type(type)) {
      const pk_value = base.generate_uuid(type);
      const to_insert = { ...record, [pk]: pk_value };
      const fields = Object.keys(to_insert);
      const keys = fields.map(quote).join(", ");
      const values = fields.map((_, i) => `:${i + 1}`).join(", ");
      const params = await this.#create_params(as, to_insert);
      await this.#sql(
        `INSERT INTO ${table} (${keys}) VALUES (${values})`,
        params,
        undefined,
        this.#auto_commit(autoCommit),
      );
      return to_insert as O;
    }

    // bigint — generate client-side via MAX
    if (base.BIGINT_STRING_TYPES.includes(type)) {
      const q = `SELECT MAX(${quote(pk)}) AS v FROM ${table}`;
      const rows = await this.#sql<{ v: string | null }[]>(q);
      const pk_value = !is.nullish(rows[0]?.v)
        ? BigInt(rows[0].v) + 1n
        : 1n;
      const to_insert = { ...record, [pk]: pk_value };
      const fields = Object.keys(to_insert);
      const keys = fields.map(quote).join(", ");
      const values = fields.map((_, i) => `:${i + 1}`).join(", ");
      const params = await this.#create_params(as, to_insert);
      await this.#sql(
        `INSERT INTO ${table} (${keys}) VALUES (${values})`,
        params,
        undefined,
        this.#auto_commit(autoCommit),
      );
      return to_insert as O;
    }

    // integer — use GENERATED ALWAYS AS IDENTITY, get PK back via RETURNING INTO
    const fields = Object.keys(record);
    const keys = fields.length > 0 ? fields.map(quote).join(", ") : undefined;
    const values = fields.map((_, i) => `:${i + 1}`).join(", ");
    const params = await this.#create_params(as, record);

    const out_bind = { dir: oracledb.BIND_OUT, type: oracledb.NUMBER };
    const q = fields.length > 0
      ? `INSERT INTO ${table} (${keys}) VALUES (${values}) RETURNING ${quote(pk)} INTO :out`
      : `INSERT INTO ${table} VALUES (DEFAULT) RETURNING ${quote(pk)} INTO :out`;

    const conn = await this.#connect();
    const result = await conn.execute(q, [...params, out_bind], {
      autoCommit: this.#auto_commit(autoCommit),
    });
    const out = (result.outBinds as unknown[])[0];
    const pk_raw = is.array(out) ? out[0] : out;
    return { ...record, [pk]: unbind_value(type, pk_raw) } as O;
  }

  async createMany<O extends Dict>(
    as: As,
    records: readonly Dict[],
  ): Promise<O[]> {
    if (records.length === 0) return [];
    for (const record of records) assert.dict(record);

    const owned = !this.#scoped;
    const conn = owned ? await this.#open() : await this.#connect();
    try {
      const pk = as.pk;
      const prepared: Dict[] = [];
      let generated_numeric: number | bigint | undefined;
      const needs_numeric = !is.null(pk) &&
        !base.is_uuid_type(as.types[pk]) &&
        records.some(record => !(pk in record));
      if (needs_numeric) {
        await this.#sql(
          `LOCK TABLE ${quote(as.table)} IN EXCLUSIVE MODE`,
          [],
          conn,
        );
      }

      for (const record of records) {
        if (is.null(pk) || pk in record) {
          prepared.push(record);
          continue;
        }
        if (as.generate_pk === false) throw E.pk_required(pk);
        const type = as.types[pk];
        if (base.is_uuid_type(type)) {
          prepared.push({ ...record, [pk]: base.generate_uuid(type) });
        } else {
          if (is.undefined(generated_numeric)) {
            const rows = await this.#sql<{ v: string | null }[]>(
              `SELECT MAX(TO_NUMBER(${quote(pk)})) AS v
                FROM ${quote(as.table)}`,
              [],
              conn,
            );
            generated_numeric = base.BIGINT_STRING_TYPES.includes(type)
              ? (!is.nullish(rows[0]?.v) ? BigInt(rows[0].v) + 1n : 1n)
              : (!is.nullish(rows[0]?.v) ? Number(rows[0].v) + 1 : 1);
          } else if (is.bigint(generated_numeric)) {
            generated_numeric++;
          } else {
            generated_numeric += 1;
          }
          prepared.push({ ...record, [pk]: generated_numeric });
        }
      }

      let fields = Object.keys(as.types).filter(field =>
        prepared.some(record => field in record),
      );
      if (fields.length === 0) fields = [Object.keys(as.types)[0]];
      const keys = fields.map(quote).join(", ");
      const values = fields.map((_, index) => `:${index + 1}`).join(", ");
      const binds: unknown[][] = await Promise.all(prepared.map(record =>
        Promise.all(fields.map(field =>
          bind_value(as.types[field], field in record ? record[field] : null),
        )),
      ));
      const query = `INSERT INTO ${quote(as.table)} (${keys}) VALUES (${values})`;
      await conn.executeMany(query, binds as any[], {
        autoCommit: false,
        batchErrors: false,
      });
      if (owned) await conn.commit();
      return prepared as O[];
    } catch (error) {
      if (owned) await conn.rollback();
      throw error;
    } finally {
      if (owned) await conn.close();
    }
  }

  #create_params(as: As, record: Dict) {
    return Promise.all(
      Object.keys(record).map(field => bind_value(as.types[field], record[field])),
    );
  }

  async update(as: As, args: { set: DataDict; where: DataDict }): Promise<number> {
    assert.nonempty(args.set);
    assert.dict(args.where);

    const set_keys = Object.keys(args.set);
    const set_parts: string[] = [];
    const set_params: unknown[] = [];
    let i = 1;

    for (const k of set_keys) {
      set_parts.push(`${quote(k)} = :${i++}`);
      set_params.push(await bind_value(as.types[k], args.set[k]));
    }

    const SET = `SET ${set_parts.join(", ")}`;
    const { WHERE, params } = await this.#where(as, args.where, i);

    const q = `UPDATE ${quote(as.table)} ${SET} ${WHERE}`;
    const conn = await this.#connect();
    const result = await conn.execute(q, [...set_params, ...params], {
      autoCommit: !this.#scoped,
    });
    return result.rowsAffected ?? 0;
  }

  async delete(as: As, args: { where: DataDict }): Promise<number> {
    assert.nonempty(args.where);

    const { WHERE, params } = await this.#where(as, args.where);
    const q = `DELETE FROM ${quote(as.table)} ${WHERE}`;
    const conn = await this.#connect();
    const result = await conn.execute(q, params, {
      autoCommit: !this.#scoped,
    });
    return result.rowsAffected ?? 0;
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
    const query = base.replace_sql_parameters(
      options.query,
      options.params,
      name => {
        values.push(options.params![name]);
        return `:${values.length}`;
      },
    );
    const rows = await this.#sql<Dict[]>(query, values, undefined, true);
    return is.defined(options.output) ? options.output.parse(rows) : undefined;
  }
}
