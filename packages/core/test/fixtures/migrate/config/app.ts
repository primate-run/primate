import config from "@primate/core/config";
import TestDB from "@/config/TestDB";

const database = process.env.PRIMATE_MIGRATION_TEST_DB ?? "./migration.db";
const port = Number(process.env.PRIMATE_MIGRATION_TEST_PORT ?? "17655");

export default config({
  conditions: ["@primate/source"],
  migrations: {
    db: new TestDB(database),
    table: "migration",
  },
  http: {
    host: "127.0.0.1",
    port,
  },
});
