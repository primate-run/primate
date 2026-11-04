import type As from "#db/As";
import type DB from "#db/DB";
import type { DBCapabilities, Schema, Transaction } from "#db/DB";
import type DataDict from "#db/DataDict";
import type Sort from "#db/Sort";
import type Types from "#db/Types";
import type With from "#db/With";
import base from "#db/common";
import E from "#db/errors";
import transaction from "#db/transaction";
import assert from "@rcompat/assert";
import dict from "@rcompat/dict";
import is from "@rcompat/is";
import type { Dict, MaybePromise, PartialDict } from "@rcompat/type";

type Tables = PartialDict<Dict[]>;

function escape_re(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function comparable(x: unknown) {
  if (is.date(x)) return x.getTime();
  if (is.url(x)) return x.href;
  return x as any;
};

function like_re(pattern: string, flags = "") {
  return new RegExp(
    "^" + escape_re(pattern)
      .replace(/\\%/g, "<<PERCENT>>")
      .replace(/\\_/g, "<<UNDERSCORE>>")
      .replace(/%/g, "[\\s\\S]*")
      .replace(/_/g, "[\\s\\S]")
      .replace(/<<PERCENT>>/g, "%")
      .replace(/<<UNDERSCORE>>/g, "_") +
    "$", flags);
}

function match(record: Dict, where: Dict) {
  return Object.entries(where).every(([k, v]) => {
    const value = record[k];

    // null where (IS NULL semantics in this DB == key absent)
    if (is.null(v)) return is.nullish(value);

    // operator objects: only plain dicts
    if (is.dict(v)) {
      // NULL / missing values don't match operator predicates
      if (is.nullish(value)) return false;

      for (const [op, op_val] of Object.entries(v as Dict)) {
        switch (op) {
          case "$like": {
            if (!is.string(value)) return false;
            if (!like_re(op_val as string).test(value)) return false;
            break;
          }

          case "$ilike": {
            if (!is.string(value)) return false;
            if (!like_re(op_val as string, "i").test(value)) return false;
            break;
          }

          case "$gte":
            if (!(comparable(value) >= comparable(op_val))) return false;
            break;

          case "$gt":
          case "$after":
            if (!(comparable(value) > comparable(op_val))) return false;
            break;

          case "$lte":
            if (!(comparable(value) <= comparable(op_val))) return false;
            break;

          case "$lt":
          case "$before":
            if (!(comparable(value) < comparable(op_val))) return false;
            break;

          case "$ne": {
            if (is.date(value) && is.date(op_val)) {
              if ((value as Date).getTime() === op_val.getTime()) return false;
              break;
            }
            if (is.url(value) && is.url(op_val)) {
              if ((value as URL).href === op_val.href) return false;
              break;
            }
            if (value === op_val) return false;
            break;
          }

          case "$in": {
            const arr = op_val as unknown[];
            if (is.date(value)) {
              if (!arr.some(item =>
                is.date(item)
                && item.getTime() === (value as Date).getTime())) return false;
              break;
            }
            if (is.url(value)) {
              if (!arr.some(item =>
                is.url(item)
                && item.href === (value as URL).href)) return false;
              break;
            }
            if (!arr.includes(value)) return false;
            break;
          }

          default:
            throw E.operator_unknown(k, op);
        }
      }

      return true;
    }

    // literal equality
    if (is.date(value) && is.date(v)) {
      return value.getTime() === (v as Date).getTime();
    }
    if (is.url(value) && is.url(v)) return value.href === (v as URL).href;

    return value === v;
  });
}

function filter(record: Dict, fields: string[]) {
  return Object.fromEntries(Object.entries(record)
    .filter(([key]) => fields.includes(key)));
}

function to_sorted<T extends Dict>(d1: T, d2: T, sort: Sort) {
  return (dict.entries(sort)
    .map(([k, value]) => [k, value === "asc" ? 1 : -1] as const)
    .reduce((sorting, [field, direction]) => {
      const left = d1[field] as T[keyof T];
      const right = d2[field] as typeof left;
      if (sorting !== 0) return sorting;
      if (left === right) return sorting;
      if (left < right) return -1 * direction;
      return direction;
    }, 0));
}

export default class MemoryDB implements DB<Tables> {
  #tables: Tables = {};
  #types: PartialDict<Types> = {};
  #sequences = new Map<string, bigint>();

  readonly capabilities?: DBCapabilities = {
    transactions: { supported: false, name: "MemoryDB" },
  };

  #use(name: string) {
    this.#tables[name] ??= [];
    return this.#tables[name];
  }

  get client() {
    return this.#tables;
  }

  get schema(): Schema {
    return {
      create: async (table, _pk, types) => {
        if (is.defined(this.#tables[table])) return;
        this.#tables[table] = [];
        this.#types[table] = types;
      },
      delete: table => {
        if (is.defined(this.#tables[table])) delete this.#tables[table];
        for (const key of this.#sequences.keys()) {
          if (key.startsWith(`${table}.`)) this.#sequences.delete(key);
        }
      },
      introspect: table => {
        if (is.undefined(this.#tables[table])) return null;
        const types = this.#types[table] ?? {};
        return Object.fromEntries(
          Object.entries(types).map(([field, type]) => [field, [type]]),
        );
      },
      alter: (table, diff) => {
        if (is.undefined(this.#types[table])) throw E.table_not_found(table);

        const types = { ...this.#types[table] };

        const { add, drop, rename } = diff;
        for (const [field, type] of Object.entries(add)) types[field] = type;
        for (const field of drop) {
          delete types[field];
          this.#sequences.delete(`${table}.${field}`);
        }
        for (const [from, to] of rename) {
          types[to] = types[from];
          delete types[from];
          const value = this.#sequences.get(`${table}.${from}`);
          if (is.defined(value)) {
            this.#sequences.set(`${table}.${to}`, value);
            this.#sequences.delete(`${table}.${from}`);
          }
        }

        this.#types[table] = types;
      },
    };
  }

  // noop
  close() { }

  transaction(): Promise<Transaction> {
    return transaction.unsupported("MemoryDB");
  }

  sequence(as: As, records: readonly Dict[]) {
    let prepared = records.map(record => ({ ...record }));
    const table = this.#use(as.table);
    for (const field of as.sequences ?? []) {
      const key = `${as.table}.${field}`;
      const type = as.types[field];
      const current = this.#sequences.get(key)
        ?? table.reduce((high, record) => {
          const value = record[field];
          if (is.undefined(value)) return high;
          const candidate = BigInt(value as number | bigint);
          return candidate > high ? candidate : high;
        }, 0n);
      const allocated = base.sequence(prepared, field, type, current);
      if (allocated.exhausted) throw E.sequence_exhausted(as.table, field);
      prepared = allocated.prepared;
      this.#sequences.set(key, allocated.high);
    }
    return prepared;
  }

  #next_id(as: As, table = this.#use(as.table)) {
    const size = table.length;
    const pk = as.pk;
    if (!is.string(pk)) throw new TypeError("MemoryDB primary key is missing");
    const type = as.types[pk];

    if (base.is_uuid_type(type)) {
      return base.generate_uuid(type);
    } else if (["u64", "u128", "i64", "i128"].includes(type)) {
      return size === 0 ? 0n : table[size - 1][pk] as bigint + 1n;
    } else {
      return size === 0 ? 0 : table[size - 1][pk] as number + 1;
    }
  }

  create<O extends Dict>(as: As, record: Dict) {
    assert.nonempty(record);

    const table = this.#use(as.table);
    const pk = as.pk;

    let to_insert = record;

    if (!is.null(pk) && !(pk in record)) {
      if (as.generate_pk === false) throw E.pk_required(pk);
      to_insert = { ...record, [pk]: this.#next_id(as) };
    }

    if (!is.null(pk)) {
      const pv = to_insert[pk];
      if (is.defined(table.find(s => s[pk] === pv))) throw E.pk_duplicate(pk);
    }

    table.push({ ...to_insert });
    return to_insert as MaybePromise<O>;
  }

  createMany<O extends Dict>(as: As, records: readonly Dict[]) {
    if (records.length === 0) return [] as O[];

    const table = this.#use(as.table);
    const staged = table.map(record => ({ ...record }));
    const inserted: Dict[] = [];
    const pk = as.pk;

    for (const record of records) {
      assert.nonempty(record);
      let to_insert = record;
      if (!is.null(pk) && !(pk in record)) {
        if (as.generate_pk === false) throw E.pk_required(pk);
        to_insert = { ...record, [pk]: this.#next_id(as, staged) };
      }
      if (!is.null(pk)) {
        const pv = to_insert[pk];
        if (is.defined(staged.find(stored => stored[pk] === pv))) {
          throw E.pk_duplicate(pk);
        }
      }
      const stored = { ...to_insert };
      staged.push(stored);
      inserted.push(to_insert);
    }

    table.push(...staged.slice(table.length));
    return inserted as O[];
  }

  read(as: As, args: {
    count: true;
    where: DataDict;
    with?: never;
  }): number;
  read(as: As, args: {
    where: DataDict;
    fields?: string[];
    limit?: number;
    sort?: Sort;
    with?: With;
  }): Dict[];
  read(as: As, args: {
    count?: true;
    where: DataDict;
    fields?: string[];
    limit?: number;
    offset?: number;
    sort?: Sort;
    with?: With;
  }): Dict[] | number {
    assert.dict(args.where);

    const table = this.#use(as.table);
    const matches = table.filter(r => match(r, args.where));

    if (args.count === true) return matches.length;

    const sort = args.sort ?? {};
    const sorted = Object.keys(sort).length === 0
      ? matches
      : matches.toSorted((a, b) => to_sorted(a, b, sort));

    const offset = args.offset ?? 0;
    const limit = args.limit ?? sorted.length;
    const base_rows = sorted.slice(offset, offset + limit);

    // no relations -> preserve existing behavior
    if (is.undefined(args.with)) {
      const fields = args.fields ?? [];
      return (fields.length === 0
        ? base_rows
        : base_rows.map(r => filter(r, fields)));
    }

    assert.dict(args.with);

    const base_fields = args.fields ?? [];

    // output objects must be detached, so as to not mutate stored rows whilst
    // attaching relations
    const out = base_rows.map(full => {
      return base_fields.length === 0
        ? { ...full }
        : filter(full, base_fields);
    });

    // need access to the full base rows to read join keys even if not projected
    const base_full = base_rows;

    for (const [r_name, rel] of Object.entries(args.with)) {
      const target_as = rel.as;
      const kind = rel.kind;
      const fk = rel.fk;
      const reverse = rel.reverse === true;
      const r_where = rel.where;
      const r_sort = rel.sort;
      const r_limit = rel.limit;
      const r_fields = rel.fields ?? [];
      const target = this.#use(target_as.table);

      function project_rel(row: Dict) {
        if (r_fields.length === 0) return { ...row };
        return filter(row, r_fields);
      };

      // reverse one: FK on parent points to target PK
      if (kind === "one" && reverse) {
        const target_pk = target_as.pk;
        if (is.null(target_pk)) throw E.relation_requires_pk("target");

        for (let i = 0; i < out.length; i++) {
          const parent_full = base_full[i];
          const fk_value = parent_full[fk];

          if (is.nullish(fk_value)) {
            (out[i])[r_name] = null;
            continue;
          }

          // filter by target_pk equality + optional where
          let candidates = target.filter(t =>
            t[target_pk] === fk_value && match(t, r_where),
          );

          if (is.defined(r_sort) && Object.keys(r_sort).length > 0) {
            candidates = candidates.toSorted((a, b) => to_sorted(a, b, r_sort));
          }

          if (is.defined(r_limit)) candidates = candidates.slice(0, r_limit);

          const got = candidates[0];
          (out[i])[r_name] = is.defined(got) ? project_rel(got) : null;
        }

        continue;
      }

      // non-reverse: FK on target points to parent PK
      const parent_pk = as.pk;
      if (is.null(parent_pk)) throw E.relation_requires_pk("parent");

      const parent_keys = new Set(base_full.map(r => r[parent_pk]));
      const grouped = new Map<unknown, Dict[]>();

      for (const row of target) {
        const key = row[fk];
        if (!parent_keys.has(key)) continue;
        if (!match(row, r_where)) continue;

        const bucket = grouped.get(key);
        if (is.defined(bucket)) bucket.push(row);
        else grouped.set(key, [row]);
      }

      for (let i = 0; i < out.length; i++) {
        const parent_full = base_full[i];
        const key = parent_full[parent_pk];

        let rows = grouped.get(key) ?? [];

        if (is.defined(r_sort) && Object.keys(r_sort).length > 0) {
          rows = rows.toSorted((a, b) => to_sorted(a, b, r_sort));
        }

        if (kind === "one") {
          if (is.defined(r_limit)) rows = rows.slice(0, r_limit);
          const got = rows[0];
          (out[i])[r_name] = is.defined(got) ? project_rel(got) : null;
        } else {
          if (is.defined(r_limit)) rows = rows.slice(0, r_limit);
          (out[i])[r_name] = rows.map(project_rel);
        }
      }
    }

    return out;
  }

  async update(as: As, args: { set: DataDict; where: DataDict }) {
    assert.nonempty(args.set);
    assert.dict(args.where);

    const table = this.#use(as.table);
    const matched = table.filter(record => match(record, args.where));
    const pk = as.pk;

    return matched.map(record => {
      const changed = dict.filter({ ...record, ...args.set },
        (_, value) => !is.null(value));
      const index = !is.null(pk)
        ? table.findIndex(stored => stored[pk] === record[pk])
        : table.findIndex(stored => stored === record);
      table.splice(index, 1, changed);
      return changed;
    }).length;
  }

  delete(as: As, args: { where: DataDict }) {
    assert.nonempty(args.where);

    const table = this.#use(as.table);
    const size_before = table.length;

    this.#tables[as.table] = table.filter(record => !match(record, args.where));

    return size_before - this.#use(as.table).length;
  }
}
