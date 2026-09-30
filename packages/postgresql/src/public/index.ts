import PostgreSQL from "#PostgreSQL";
import type { PostgreSQLConfig } from "#PostgreSQL";

export type {
  ForkOptions,
  PoolOptions,
} from "@primate/core/db";
export type {
  PostgreSQLConfig,
} from "#PostgreSQL";

export default (config: PostgreSQLConfig) => new PostgreSQL(config);
