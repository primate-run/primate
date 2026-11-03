export type { default as As } from "#db/As";
export type { default as DataDict } from "#db/DataDict";
export type {
  default as DB,
  ForkableDB,
  ForkOptions,
  PoolOptions,
  Schema,
} from "#db/DB";
export type { default as PK } from "#db/PK";
export type { default as ReadArgs } from "#db/ReadArgs";
export type { default as ReadRelationsArgs } from "#db/ReadRelationsArgs";
export type { default as Sort } from "#db/Sort";
export type {
  ExtractPlaceholders, SQLDB,
  SQLOptions,
  SQLParameters,
  SQLResult,
} from "#db/SQLDB";
export type { default as TypeMap } from "#db/TypeMap";
export type { default as Types } from "#db/Types";
export type { default as With } from "#db/With";

import common from "#db/common";
import sql from "#db/SQLDB";

const db = Object.assign(common, {
  replace_sql_parameters: sql.replace_parameters,
  sql_placeholders: sql.placeholders,
});

export default db;
