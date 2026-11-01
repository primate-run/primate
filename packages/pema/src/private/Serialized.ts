import type { Dict, JSONValue } from "@rcompat/type";

type DT<D extends string = string> = { datatype?: D };

type PrimitiveSerialized =
  | { type: "string" } & DT
  | { type: "boolean" } & DT
  | { type: "symbol" } & DT
  | { type: "null" } & DT
  | { type: "undefined" } & DT
  | { type: "date" } & DT
  | { type: "blob" } & DT
  | { type: "file" } & DT
  | { type: "url" } & DT
  | { type: "uuid" } & DT
  | { type: "uuid_v4" } & DT
  | { type: "uuid_v7" } & DT
  | { type: "function" }
  ;

type NumberSerialized = { type: "number"; sequence?: true } & DT;
type BigIntSerialized = { type: "bigint"; sequence?: true } & DT;

type StructuralSerialized =
  | { type: "newable"; of: string }
  | { type: "literal"; value: JSONValue }
  | { type: "array"; of: Serialized }
  | { type: "tuple"; of: Serialized[] }
  | { type: "record"; key: Serialized; value: Serialized }
  | { type: "object"; properties: Dict<Serialized> }
  | { type: "union"; of: Serialized[] }
  | { type: "optional"; of: Serialized }
  | { type: "default"; of: Serialized }
  | { type: "partial"; of: Serialized }
  | { type: "schema"; of: Serialized }
  | { type: "json"; datatype: "json"; of?: Serialized; dictionary?: true }
  | { type: "omit"; properties: Dict<Serialized> }
  | { type: "enum"; datatype: "u8"; values: Dict<number> }
  | { type: "pure" }
  | { type: "is" }
  ;

type Serialized =
  | PrimitiveSerialized
  | NumberSerialized
  | BigIntSerialized
  | StructuralSerialized
  ;

export type { Serialized as default };
