import type As from "#db/As";
import type ReadArgs from "#db/ReadArgs";
import type ReadRelationsArgs from "#db/ReadRelationsArgs";
import type With from "#db/With";
import type { Dict } from "@rcompat/type";
import type { DataKey } from "pema";
import is from "@rcompat/is";

const UNSIGNED_BIGINT_TYPES = ["u64", "u128"];
const SIGNED_BIGINT_TYPES = ["i128"];
const BIGINT_STRING_TYPES = [...UNSIGNED_BIGINT_TYPES, ...SIGNED_BIGINT_TYPES];
const INT_TYPES = ["u8", "u16", "u32", "i8", "i16", "i32"];
const UUID_TYPES = ["uuid", "uuid_v4", "uuid_v7"] as DataKey[];

function sequence_max(type: DataKey) {
  if (type === "u8") return 255n;
  if (type === "u16") return 65_535n;
  if (type === "u32") return 4_294_967_295n;
  if (type === "u64") return (1n << 64n) - 1n;
  if (type === "u128") return (1n << 128n) - 1n;
  throw new TypeError(`invalid sequence type ${type}`);
}

function sequence(
  records: readonly Dict[],
  field: string,
  type: DataKey,
  current: bigint,
) {
  const prepared = records.map(record => ({ ...record }));
  const maximum = sequence_max(type);
  let high = current;
  for (const record of prepared) {
    if (field in record) {
      const explicit = BigInt(record[field] as number | bigint);
      if (explicit > high) high = explicit;
      continue;
    }
    if (high >= maximum) return { exhausted: true as const, high, prepared };
    high++;
    record[field] = UNSIGNED_BIGINT_TYPES.includes(type) ? high : Number(high);
  }
  return { exhausted: false as const, high, prepared };
}

function bytes_to_hex(bytes: Uint8Array) {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

function uuid_v7() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));

  const ts = BigInt(Date.now());
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  bytes[6] = (bytes[6] & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant

  const hex = bytes_to_hex(bytes);

  return (
    hex.slice(0, 8) + "-" +
    hex.slice(8, 12) + "-" +
    hex.slice(12, 16) + "-" +
    hex.slice(16, 20) + "-" +
    hex.slice(20)
  );
}

function generate_uuid(type: typeof UUID_TYPES[number]): string {
  if (type === "uuid_v4") return crypto.randomUUID();
  // "uuid" and "uuid_v7" both use v7 as the best native choice
  return uuid_v7();
}

function is_uuid_type(type: DataKey): type is typeof UUID_TYPES[number] {
  return UUID_TYPES.includes(type);
}

const BASE = {
  withed(args: ReadArgs & { with?: With }): args is ReadRelationsArgs {
    return is.defined(args.with);
  },

  fields(base: string[] | undefined, ...add: (string | null)[]) {
    if (is.undefined(base)) return undefined;
    const set = new Set(base);
    for (const f of add) if (!is.null(f)) set.add(f);
    return [...set];
  },

  project(row: Dict, fields?: string[]) {
    if (is.undefined(fields) || fields.length === 0) return { ...row };
    const out: Dict = {};
    for (const k of fields) if (k in row) out[k] = row[k];
    return out;
  },

  expand(as: As, fields: string[] | undefined, relations: With) {
    const fks = Object.values(relations)
      .flatMap(r => r.reverse === true ? [r.fk] : []);
    return BASE.fields(fields, as.pk, ...fks);
  },

  generate_uuid,
  is_uuid_type,
  sequence,
  sequence_max,

  BIGINT_STRING_TYPES,
  UNSIGNED_BIGINT_TYPES,
  INT_TYPES,
  UUID_TYPES,
};

export default BASE;
