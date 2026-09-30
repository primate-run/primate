import MySQL from "#MySQL";
import type { MySQLConfig } from "#MySQL";

export type { ForkOptions, PoolOptions } from "@primate/core/db";
export type { MySQLConfig } from "#MySQL";

export default (config: MySQLConfig) => new MySQL(config);
