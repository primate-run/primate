import type { PrimitiveParam } from "@rcompat/sqlite";

type Validate<T extends { [K in keyof T]: PrimitiveParam }> = T;

type ColumnTypes = Validate<{
  BLOB: Uint8Array<ArrayBuffer>;
  INTEGER: bigint | number;
  NULL: null;
  REAL: number;
  TEXT: string;
}>;

export type { ColumnTypes as default };
