import typemap from "#typemap";
import type {
  As, DataDict,
  ForkableDB, ForkOptions, PoolOptions,
  ReadArgs, ReadRelationsArgs,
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
import type { Dict } from "@rcompat/type";
import type {
  Pool,
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from "mysql2/promise";
import mysql from "mysql2/promise";
import type { DataKey, Parsed } from "pema";
import p from "pema";

const BIND_BY = ":";
const Q = sql.Q;

function bigint_cast(arg: string) {
  return `CAST(${arg} AS DECIMAL(65,0))`;
}

function is_bigint_key(k: string) {
  return k === "u64" || k === "u128" || k === "i64" || k === "i128";
}

function order_by(types: Types, sort?: Sort, alias?: string) {
  if (is.undefined(sort)) return "";
  const entries = Object.entries(sort);
  if (entries.length === 0) return "";

  const parts = entries.map(([k, dir]) => {
    const quoted = sql.quote(k);
    const base = is.defined(alias) ? `${alias}.${quoted}` : quoted;
    const expression = is_bigint_key(types[k]) ? bigint_cast(base) : base;
    return `${expression} ${dir.toLowerCase() === "desc" ? "DESC" : "ASC"}`;
  });

  return ` ORDER BY ${parts.join(", ")}`;
}

function get_column(key: DataKey) {
  return typemap[key].column;
}

async function bind_value(key: DataKey, value: unknown) {
  if (is.null(value)) return null;
  return await typemap[key].bind(value as never);
}

function unbind_value(key: DataKey, value: unknown) {
  return typemap[key].unbind(value as never);
}

function unbind(types: Types, row: Dict) {
  return sql.unbind<ReturnType<typeof unbind_value>>(types, row, unbind_value);
}

function columns_to_types(data_t: string, column_t: string): DataKey[] {
  const unsigned = column_t.includes("unsigned");

  if (data_t === "varchar") return ["string", "url"];
  if (data_t === "text") return ["string", "url", "time"];
  if (data_t === "binary" && column_t.includes("(16)")) return base.UUID_TYPES;
  if (data_t === "smallint") return unsigned ? ["u16"] : ["i16"];
  if (data_t === "int") return unsigned ? ["u32"] : ["i32"];
  if (data_t === "bigint") return unsigned ? ["u64"] : ["i64"];
  if (data_t === "decimal") return ["u128", "i128"];
  if (data_t === "double") return ["f32", "f64"];
  if (data_t === "datetime") return ["datetime"];
  if (data_t === "tinyint" && column_t === "tinyint(1)") return ["boolean"];
  if (data_t === "tinyint") return unsigned ? ["u8"] : ["i8", "boolean"];
  if (data_t === "blob") return ["blob"];
  if (data_t === "json") return ["json"];
  return [];
}

const pool_schema = p({
  max: p.uint.min(1).max(65_535).optional(),
  connectTimeout: p.uint.min(1).max(2_147_483_647).optional(),
  idleTimeout: p.uint.max(2_147_483_647).optional(),
});

const schema = p({
  host: p.string.default("localhost"),
  port: p.uint.port().default(3306),
  database: p.string,
  password: p.string.optional(),
  username: p.string.optional(),
  jsonStrings: p.boolean.default(true),
  pool: pool_schema.optional(),
});

const fork_schema = p({
  pool: pool_schema.optional(),
});

export type MySQLConfig = {
  host?: string;
  port?: number;
  database: string;
  password?: string;
  username?: string;
  jsonStrings?: boolean;
  pool?: PoolOptions;
};

type ParsedConfig = ReturnType<typeof schema.parse>;

function create_client(parsed: ParsedConfig) {
  return mysql.createPool({
    host: parsed.host,
    port: parsed.port,
    database: parsed.database,
    user: parsed.username,
    password: parsed.password,
    namedPlaceholders: true,
    bigNumberStrings: true,
    supportBigNumbers: true,
    jsonStrings: parsed.jsonStrings,
    ...is.defined(parsed.pool?.max)
      ? { connectionLimit: parsed.pool.max, maxIdle: parsed.pool.max }
      : {},
    ...is.defined(parsed.pool?.connectTimeout)
      ? { connectTimeout: parsed.pool.connectTimeout }
      : {},
    ...is.defined(parsed.pool?.idleTimeout)
      ? { idleTimeout: parsed.pool.idleTimeout }
      : {},
  });
}

export default class MySQL
  implements SQLDB<Pool>, ForkableDB<Pool, MySQL> {
  static config: typeof schema.input;

  #factory: () => Pool;
  #client?: Pool;
  #config: ParsedConfig;
  #debug = false;
  #explain: Dict<{ query: string; plans: string[] }> = {};
  #scoped_connection?: PoolConnection;
  #scoped_lock_acquisitions = new Map<string, Promise<void>>();
  #scoped_locks = new Set<string>();

  constructor(config: MySQLConfig, options?: { debug?: boolean }) {
    const parsed = schema.parse(config);
    this.#config = parsed;
    this.#factory = () => create_client(parsed);
    this.#debug = options?.debug ?? false;
  }

  get #db() {
    return this.#client ??= this.#factory();
  }

  get client() {
    return this.#db;
  }

  get #query_client() {
    return this.#scoped_connection ?? this.#db;
  }

  /** Creates a separate pool using the same endpoint and credentials. */
  fork(options: ForkOptions = {}) {
    const parsed = fork_schema.parse(options);
    return new MySQL({
      ...this.#config,
      pool: { ...this.#config.pool, ...parsed.pool },
    }, { debug: this.#debug });
  }

  async #sql<T = RowDataPacket[]>(
    query: string,
    params?: unknown,
    client: Pool | PoolConnection = this.#query_client,
  ) {
    const [rows] = await client.query(query, params as any);
    return rows as T;
  }

  async #execute<T = ResultSetHeader>(
    query: string,
    params?: Dict,
    client: Pool | PoolConnection = this.#query_client,
  ) {
    const [result] = await client.execute(query, params as any);
    return result as T;
  }

  async #capture(table: string, query: string, params?: Dict) {
    if (!this.#debug) return;
    const rows = await this.#sql<RowDataPacket[]>(`EXPLAIN ${query}`, params);
    this.#explain[table] = { query, plans: rows.map(r => JSON.stringify(r)) };
  }

  get explain() {
    return this.#explain;
  }

  async close() {
    await this.#db.end();
  }

  /**
   * Pins one connection for Store operations. Row locking requires a
   * transactional storage engine such as InnoDB.
   */
  transaction() {
    return base.transaction.start(this, async () => {
      const connection = await this.#db.getConnection();
      try {
        await connection.beginTransaction();
      } catch (error) {
        connection.release();
        throw error;
      }
      const executor = new MySQL(this.#config, { debug: this.#debug });
      executor.#client = this.#db;
      executor.#scoped_connection = connection;
      let released = false;

      const discard = () => {
        if (released) return;
        released = true;
        try {
          connection.destroy();
        } catch {
          // The original lifecycle failure remains authoritative.
        }
      };

      const release = async () => {
        if (released) return;
        try {
          await executor.#release_scoped_locks();
        } catch (error) {
          discard();
          throw error;
        }
        released = true;
        connection.release();
      };

      return {
        executor,
        commit: async () => {
          await connection.commit();
          await release();
        },
        rollback: async () => {
          if (released) return;
          try {
            await connection.rollback();
          } catch (error) {
            discard();
            throw error;
          }
          await release();
        },
      };
    });
  }

  async #release_scoped_locks() {
    const connection = this.#scoped_connection;
    if (is.undefined(connection)) return;
    await Promise.all(this.#scoped_lock_acquisitions.values());
    for (const lock of this.#scoped_locks) {
      await this.#sql("SELECT RELEASE_LOCK(:lock)", { lock }, connection);
    }
    this.#scoped_locks.clear();
  }

  async #acquire_scoped_lock(lock: string, connection: PoolConnection) {
    if (this.#scoped_locks.has(lock)) return;
    const existing = this.#scoped_lock_acquisitions.get(lock);
    if (is.defined(existing)) return await existing;

    const acquisition = (async () => {
      const rows = await this.#sql<RowDataPacket[]>(
        "SELECT GET_LOCK(:lock, 30) AS acquired",
        { lock },
        connection,
      );
      if (Number(rows[0]?.acquired) !== 1) {
        throw new Error("bulk insert lock timeout");
      }
      this.#scoped_locks.add(lock);
    })();
    this.#scoped_lock_acquisitions.set(lock, acquisition);
    try {
      await acquisition;
    } finally {
      if (this.#scoped_lock_acquisitions.get(lock) === acquisition) {
        this.#scoped_lock_acquisitions.delete(lock);
      }
    }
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

  get schema(): Schema {
    return {
      create: async (table, pk, types) => {
        const columns: string[] = [];

        for (const [key, value] of Object.entries(types)) {
          const type = get_column(value);
          if (key === pk.name) {
            const is_int = base.INT_TYPES.includes(value);
            const auto = pk.generate && is_int ? " AUTO_INCREMENT" : "";
            // 36 is UUID length
            const pk_type = value === "string" ? "VARCHAR(36)" : type;
            columns.push(`${sql.quote(key)} ${pk_type} PRIMARY KEY${auto}`);
          } else {
            columns.push(`${sql.quote(key)} ${type}`);
          }
        }

        await this.#sql(Q`CREATE TABLE IF NOT EXISTS ${table} (${columns})`);
        await this.#ensure_sequences();
      },
      delete: async table => {
        await this.#sql(Q`DROP TABLE IF EXISTS ${table}`);
        await this.#ensure_sequences();
        await this.#sql(
          `DELETE FROM \`__primate_sequences\`
           WHERE LEFT(\`id\`, CHAR_LENGTH(:prefix)) = :prefix`,
          { prefix: `${table}.` },
        );
      },
      introspect: async table => {
        const rows = await this.#sql<RowDataPacket[]>(`
          SELECT COLUMN_NAME, DATA_TYPE, COLUMN_TYPE
          FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = :name
        `, { name: table });

        if (rows.length === 0) return null;

        const result: Dict<DataKey[]> = {};
        for (const row of rows) {
          const candidates = columns_to_types(row.DATA_TYPE, row.COLUMN_TYPE);
          if (candidates.length > 0) result[row.COLUMN_NAME] = candidates;
        }

        return result;
      },
      alter: async (table, diff) => {
        const existing = await this.schema.introspect(table);
        if (is.null(existing)) throw E.table_not_found(table);

        for (const [from, to] of diff.rename) {
          await this.#sql(Q`
            ALTER TABLE ${table}
            RENAME COLUMN ${[sql.quote(from)]} TO ${[sql.quote(to)]}`);
          await this.#ensure_sequences();
          await this.#sql(`UPDATE \`__primate_sequences\` SET \`id\` = :to
            WHERE \`id\` = :from`, {
            from: `${table}.${from}`,
            to: `${table}.${to}`,
          });
        }

        const parts: string[] = [];
        for (const field of diff.drop) {
          parts.push(`DROP COLUMN ${sql.quote(field)}`);
        }
        for (const [field, type] of Object.entries(diff.add)) {
          parts.push(`ADD COLUMN ${sql.quote(field)} ${get_column(type)}`);
        }
        if (parts.length > 0) {
          await this.#sql(Q`ALTER TABLE ${table} ${[parts.join(", ")]}`);
        }
        if (diff.drop.length > 0) {
          await this.#ensure_sequences();
          for (const field of diff.drop) {
            await this.#sql(`DELETE FROM \`__primate_sequences\`
              WHERE \`id\` = :id`, { id: `${table}.${field}` });
          }
        }
      },
    };
  }

  async #where(as: As, where: DataDict): Promise<[string, Dict]> {
    const fields = Object.keys(where);
    if (fields.length === 0) return ["", {}];

    const parts: string[] = [];
    const binds: Dict = {};

    for (const field of fields) {
      const value = where[field];
      const datatype = as.types[field];
      const q = sql.quote(field);
      const quoted = q;

      if (is.null(value)) {
        parts.push(`${quoted} IS NULL`);
        continue;
      }

      if (is.dict(value)) {
        const ops = Object.entries(value);
        if (ops.length === 0) throw E.operator_empty(field);

        for (const [op, op_value] of ops) {
          const bind_key = sql.bindKey(field, op);
          const ph = `${BIND_BY}${bind_key}`;
          const numeric = is_bigint_key(datatype);
          const lhs = numeric ? bigint_cast(quoted) : quoted;
          const rhs = numeric ? bigint_cast(ph) : ph;
          if (op !== "$in") {
            binds[bind_key] = await bind_value(datatype, op_value);
          }

          switch (op) {
            case "$like":
              parts.push(`${quoted} LIKE BINARY ${ph}`);
              break;
            case "$ilike":
              parts.push(`LOWER(${quoted}) LIKE LOWER(${ph})`);
              break;
            case "$ne":
              parts.push(`${lhs} != ${rhs}`);
              break;
            case "$gt":
            case "$gte":
            case "$lt":
            case "$lte":
            case "$after":
            case "$before": {
              const sql_op = sql.OPS[op];
              parts.push(`${lhs} ${sql_op} ${rhs}`);
              break;
            }
            case "$in": {
              const array = op_value as unknown[];
              const placeholders: string[] = [];
              for (let i = 0; i < array.length; i++) {
                const key = `${sql.bindKey(field, `in${i}`)}`;
                binds[key] = await bind_value(datatype, array[i]);
                const ph = `${BIND_BY}${key}`;
                placeholders.push(is_bigint_key(datatype) ? bigint_cast(ph) : ph);
              }
              const lhs = is_bigint_key(datatype) ? bigint_cast(quoted) : quoted;
              parts.push(`${lhs} IN (${placeholders.join(", ")})`);
              break;
            }
            default:
              throw E.operator_unknown(field, op);
          }
        }
        continue;
      }

      parts.push(`${quoted} = ${BIND_BY}${field}`);
      binds[field] = await bind_value(datatype, value);
    }

    return [`WHERE ${parts.join(" AND ")}`, binds];
  }

  #set(set: DataDict) {
    const columns = Object.keys(set);
    if (columns.length === 0) throw E.field_required("set");
    return Q`SET ${columns.map(c => `${sql.quote(c)}=${BIND_BY}s_${c}`)}`;
  }

  async #bind_set(types: Types, set: DataDict) {
    const columns = Object.keys(set);
    if (columns.length === 0) throw E.field_required("set");

    const params: Dict = {};
    for (const c of columns) {
      params[`s_${c}`] = await bind_value(types[c], set[c]);
    }
    return params;
  }

  async #generate_pk(as: As, client: Pool | PoolConnection =
    this.#query_client) {
    const pk = as.pk!;
    const type = as.types[pk];
    const table = as.table;

    if (base.is_uuid_type(type)) return base.generate_uuid(type);

    if (base.BIGINT_STRING_TYPES.includes(type)) {
      const cast = bigint_cast(sql.quote(pk));
      const q = `SELECT MAX(${cast}) AS v FROM ${sql.quote(table)}`;
      const rows = await this.#sql<RowDataPacket[]>(q, undefined, client);
      const v = rows[0]?.v;
      return v ? BigInt(v) + 1n : 1n;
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

  async #create_params(types: Types, record: Dict) {
    const params: Dict = {};
    for (const k of Object.keys(record)) {
      params[k] = await bind_value(types[k], record[k]);
    }
    return params;
  }

  async #ensure_sequences(client: Pool | PoolConnection = this.#query_client) {
    await this.#sql(`CREATE TABLE IF NOT EXISTS \`__primate_sequences\` (
      \`id\` VARCHAR(255) PRIMARY KEY,
      \`value\` DECIMAL(39, 0) NOT NULL
    )`, undefined, client);
  }

  async sequence(as: As, records: readonly Dict[]): Promise<Dict[]> {
    if ((as.sequences?.length ?? 0) === 0) return records.map(r => ({ ...r }));
    const owned = is.undefined(this.#scoped_connection);
    if (owned) await this.#ensure_sequences();
    const connection = owned
      ? await this.#db.getConnection()
      : this.#scoped_connection!;
    if (owned) await connection.beginTransaction();
    try {
      let prepared = records.map(record => ({ ...record }));
      for (const field of as.sequences!) {
        const id = `${as.table}.${field}`;
        const column = sql.quote(field);
        const table = sql.quote(as.table);
        await this.#sql(`INSERT INTO \`__primate_sequences\`
          (\`id\`, \`value\`)
          SELECT :id, COALESCE(MAX(CAST(${column} AS DECIMAL(39, 0))), 0)
          FROM ${table}
          ON DUPLICATE KEY UPDATE
            \`id\` = \`__primate_sequences\`.\`id\``, { id }, connection);
        const rows = await this.#sql<RowDataPacket[]>(
          `SELECT CAST(\`value\` AS CHAR) AS value
           FROM \`__primate_sequences\` WHERE \`id\` = :id FOR UPDATE`,
          { id }, connection,
        );
        const allocated = base.sequence(
          prepared, field, as.types[field], BigInt(rows[0].value),
        );
        if (allocated.exhausted) throw E.sequence_exhausted(as.table, field);
        await this.#sql(`UPDATE \`__primate_sequences\` SET \`value\` = :value
          WHERE \`id\` = :id`, {
          id,
          value: allocated.high.toString(),
        }, connection);
        prepared = allocated.prepared;
      }
      if (owned) await connection.commit();
      return prepared;
    } catch (error) {
      if (owned) await connection.rollback();
      throw error;
    } finally {
      if (owned) connection.release();
    }
  }

  async create<O extends Dict>(as: As, record: Dict): Promise<O> {
    return await this.#create_record<O>(as, record, this.#query_client);
  }

  async #create_record<O extends Dict>(
    as: As,
    record: Dict,
    client: Pool | PoolConnection,
  ): Promise<O> {
    assert.dict(record);

    const pk = as.pk;
    const table = as.table;

    // PK provided or none defined, simple insert
    if (is.null(pk) || pk in record) {
      const [keys, values] = this.#create(record);
      const query = keys.length > 0
        ? Q`INSERT INTO ${table} (${keys}) VALUES (${values})`
        : Q`INSERT INTO ${table} () VALUES ()`;
      await this.#sql(query, await this.#create_params(as.types, record), client);
      return record as O;
    }

    if (as.generate_pk === false) throw E.pk_required(pk);

    const type = as.types[pk];

    // integer types, use AUTO_INCREMENT
    if (!base.BIGINT_STRING_TYPES.includes(type) && !base.is_uuid_type(type)) {
      const [keys, values] = this.#create(record);
      const query = keys.length > 0
        ? Q`INSERT INTO ${table} (${keys}) VALUES (${values})`
        : Q`INSERT INTO ${table} () VALUES ()`;
      const result = await this.#execute<ResultSetHeader>(query,
        await this.#create_params(as.types, record), client);
      const pk_value = unbind_value(type, result.insertId);
      return { ...record, [pk]: pk_value } as O;
    }

    // string or bigint, generate manually
    const pk_value = await this.#generate_pk(as, client);
    const to_insert = { ...record, [pk]: pk_value };
    const [keys, values] = this.#create(to_insert);
    const query = Q`INSERT INTO ${table} (${keys}) VALUES (${values})`;
    await this.#sql(query, await this.#create_params(as.types, to_insert), client);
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
    const limit = 65_535;
    if (parameter_count > limit) {
      throw E.batch_parameters_exceeded(limit, parameter_count);
    }

    const owned = is.undefined(this.#scoped_connection);
    const connection = owned
      ? await this.#db.getConnection()
      : this.#scoped_connection!;
    if (owned) await connection.beginTransaction();
    let lock: string | undefined;
    let acquired_lock = false;
    try {
      const generated_type = is.null(pk) ? undefined : as.types[pk];
      const needs_bigint = !is.null(pk) &&
        base.BIGINT_STRING_TYPES.includes(generated_type!) &&
        records.some(record => !(pk in record));
      if (needs_bigint) {
        lock = `primate:${this.#config.database}:${as.table}:pk`;
        if (owned) {
          const rows = await this.#sql<RowDataPacket[]>(
            "SELECT GET_LOCK(:lock, 30) AS acquired",
            { lock },
            connection,
          );
          if (Number(rows[0]?.acquired) !== 1) {
            throw new Error("bulk insert lock timeout");
          }
          acquired_lock = true;
        } else {
          await this.#acquire_scoped_lock(lock, connection);
        }
      }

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
            ? await this.#generate_pk(as, connection) as bigint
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
          params[key] = field in prepared[i]
            ? await bind_value(as.types[field], prepared[i][field])
            : null;
          placeholders.push(`${BIND_BY}${key}`);
        }
        values.push(`(${placeholders.join(", ")})`);
      }
      const query = `INSERT INTO ${sql.quote(as.table)} (${
        fields.map(sql.quote).join(", ")
      }) VALUES ${values.join(", ")}`;
      const result = await this.#execute<ResultSetHeader>(
        query,
        params,
        connection,
      );
      if (owned) await connection.commit();

      if (!database_generated) return prepared as O[];
      const increment_rows = await this.#sql<RowDataPacket[]>(
        "SELECT @@auto_increment_increment AS v",
        undefined,
        connection,
      );
      const increment = Number(increment_rows[0].v);
      let generated = Number(result.insertId);
      const type = as.types[pk!];
      return prepared.map(record => {
        if (pk! in record) return record as O;
        const value = unbind_value(type, generated);
        generated += increment;
        return { ...record, [pk!]: value } as O;
      });
    } catch (error) {
      if (owned) await connection.rollback();
      throw error;
    } finally {
      if (is.defined(lock)) {
        if (owned && acquired_lock) {
          await this.#sql("SELECT RELEASE_LOCK(:lock)", { lock }, connection);
        }
      }
      if (owned) connection.release();
    }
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
    const [WHERE, binds] = await this.#where(as, where);
    const table = as.table;
    const query = `SELECT COUNT(*) AS n FROM ${sql.quote(table)} ${WHERE}`;
    const rows = await this.#sql<RowDataPacket[]>(query, binds);
    await this.#capture(table, query, binds);
    return Number(rows[0]?.n ?? 0);
  }

  async #base_query(as: As, args: {
    fields?: string[];
    where: DataDict;
    sort?: Sort;
    limit?: number;
    offset?: number;
  }) {
    const SELECT = is.undefined(args.fields)
      ? "*"
      : args.fields.map(sql.quote).join(", ");
    const [WHERE, binds] = await this.#where(as, args.where);
    const ORDER_BY = order_by(as.types, args.sort);
    const LIMIT = is.defined(args.limit) ? ` LIMIT ${args.limit}` : "";
    const OFFSET = is.defined(args.offset) ? ` OFFSET ${args.offset}` : "";
    const table = sql.quote(as.table);
    return [
      `SELECT ${SELECT} FROM ${table} ${WHERE}${ORDER_BY}${LIMIT}${OFFSET}`,
      binds,
    ] as const;
  }

  async #read(as: As, args: ReadArgs) {
    const [query, binds] = await this.#base_query(as, args);
    const rows = await this.#sql<RowDataPacket[]>(query, binds);
    await this.#capture(as.table, query, binds);
    return rows.map(r => unbind(as.types, r));
  }

  async #read_locked(as: As, args: ReadArgs) {
    const [query, binds] = await this.#base_query(as, args);
    const locked = `${query} FOR UPDATE`;
    const rows = await this.#sql<RowDataPacket[]>(locked, binds);
    await this.#capture(as.table, locked, binds);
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

  async #attach_relation(as: As, args: {
    rows: Dict[];
    out: Dict[];
    table: string;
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
    const in_binds: Dict = {};
    const placeholders: string[] = [];

    for (let i = 0; i < args.join_values.length; i++) {
      const key = `${args.by}__in${i}`;
      in_binds[key] = await bind_value(args.as.types[args.by],
        args.join_values[i]);
      placeholders.push(`${BIND_BY}${key}`);
    }

    const [where, where_binds] = await this.#where(args.as, args.where);
    const where_part = where ? where.slice("WHERE ".length) : "";
    const numeric = is_bigint_key(args.as.types[args.by]);
    const in_placeholders = numeric
      ? placeholders.map(bigint_cast)
      : placeholders;
    const cast = bigint_cast(sql.quote(args.by));

    const lhs = numeric ? cast : Q`${args.by}`;
    const in_part = `${lhs} IN (${in_placeholders.join(", ")})`;

    const where_parts = where_part
      ? [`(${where_part})`, `(${in_part})`]
      : [in_part];
    const WHERE = `WHERE ${where_parts.join(" AND ")}`;

    const all_columns = Object.keys(args.as.types);
    const fields = is.defined(args.fields) && is.uint(args.fields.length)
      ? args.fields
      : all_columns;
    const select_fields = [...new Set([...fields, args.by])];
    const SELECT = select_fields.map(sql.quote).join(", ");

    const base_order = `${numeric ? cast : Q`${args.by}`} ASC`;
    const user_order = order_by(args.as.types, args.sort)
      .replace(/^ ORDER BY /, "");
    const ORDER_BY = user_order
      ? ` ORDER BY ${base_order}, ${user_order}`
      : ` ORDER BY ${base_order}`;

    const table = sql.quote(args.as.table);
    let query: string;

    if (is.defined(per_parent)) {
      const partition = numeric ? cast : Q`${args.by}`;
      const rn_order = user_order ? ` ORDER BY ${user_order}` : "";

      query = `
        SELECT ${SELECT} FROM (
          SELECT
            ${SELECT},
            ROW_NUMBER() OVER (
              PARTITION BY ${partition}
              ${rn_order}
            ) AS __rn
          FROM ${table}
          ${WHERE}
        ) ranked
        WHERE __rn <= ${per_parent}
        ${ORDER_BY}
      `;
    } else {
      query = `SELECT ${SELECT} FROM ${table} ${WHERE}${ORDER_BY}`;
    }

    const binds = { ...where_binds, ...in_binds };
    const rows = await this.#sql<RowDataPacket[]>(query, binds);
    await this.#capture(args.as.table, query, binds);
    return rows.map(r => unbind(args.as.types, r));
  }

  #join(as: As, aliases: Dict<string>, relation: NonNullable<With[string]>) {
    const parent_alias = aliases[as.table];
    const alias = aliases[relation.as.table];
    const table = sql.quote(relation.as.table);

    const by = relation.reverse ? relation.as.pk : relation.fk;
    const parent_by = relation.reverse ? relation.fk : as.pk;

    if (is.null(by)) throw E.relation_requires_pk("target");
    if (is.null(parent_by)) throw E.relation_requires_pk("parent");

    const left = `${alias}.${sql.quote(by)}`;
    const right = `${parent_alias}.${sql.quote(parent_by)}`;

    return `LEFT JOIN ${table} ${alias} ON ${left} = ${right}`;
  }

  async #read_joined(as: As, args: ReadRelationsArgs): Promise<Dict[]> {
    if (is.null(as.pk)) throw E.relation_requires_pk("parent");

    const tables = [as.table, ...Object.values(args.with).map(r => r.as.table)];
    const aliases = sql.aliases(tables);
    const alias = aliases[as.table];
    const fields = base.fields(args.fields, as.pk) ?? Object.keys(as.types);

    const SELECT = [
      ...fields.map(f => `${alias}.${sql.quote(f)} AS ${alias}_${f}`),
      ...Object.values(args.with).flatMap(relation => {
        const r_alias = aliases[relation.as.table];
        const r_fields = !is.null(relation.as.pk)
          ? base.fields(relation.fields, relation.as.pk)
          : relation.fields;
        return (r_fields ?? Object.keys(relation.as.types))
          .map(f => `${r_alias}.${sql.quote(f)} AS ${r_alias}_${f}`);
      }),
    ].join(", ");

    const [SUBQUERY, binds] = await this.#base_query(as, { ...args, fields });
    const FROM = `(${SUBQUERY}) ${alias}`;
    const JOINS = Object.values(args.with)
      .map(relation => this.#join(as, aliases, relation))
      .join("\n");
    const ORDER_BY = order_by(as.types, args.sort, alias);

    const query = `SELECT ${SELECT} FROM ${FROM} ${JOINS} ${ORDER_BY}`;
    const rows = await this.#sql<RowDataPacket[]>(query, binds);

    this.#capture(as.table, query, binds);

    return sql.nest(as, { rows, aliases }, args, unbind_value);
  }

  async update(as: As, args: { set: DataDict; where: DataDict }) {
    assert.nonempty(args.set);
    assert.dict(args.where);

    const [WHERE, where_binds] = await this.#where(as, args.where);
    const SET = this.#set(args.set);
    const set_binds = await this.#bind_set(as.types, args.set);
    const query = `UPDATE ${sql.quote(as.table)} ${SET} ${WHERE}`;
    const binds = { ...where_binds, ...set_binds };

    const result = await this.#execute<ResultSetHeader>(query, binds);
    return result.affectedRows;
  }

  async delete(as: As, args: { where: DataDict }) {
    assert.nonempty(args.where);

    const [WHERE, binds] = await this.#where(as, args.where);
    const query = `DELETE FROM ${sql.quote(as.table)} ${WHERE}`;
    const result = await this.#execute<ResultSetHeader>(query, binds);
    return result.affectedRows;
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
        return "?";
      },
    );
    const rows = await this.#sql<RowDataPacket[]>(query, values);
    return is.defined(options.output) ? options.output.parse(rows) : undefined;
  }
}
