import MongoDB from "#MongoDB";
import type { MongoDBConfig } from "#MongoDB";

export type { ForkOptions, PoolOptions } from "@primate/core/db";
export type { MongoDBConfig } from "#MongoDB";

export default (config: MongoDBConfig) => new MongoDB(config);
