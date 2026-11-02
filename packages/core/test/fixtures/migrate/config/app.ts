import config from "@primate/core/config";
import TestDB from "@/config/TestDB";
import readonly from "@/config/readonly";

const database = process.env.PRIMATE_MIGRATION_TEST_DB ?? "./migration.db";
const port = Number(process.env.PRIMATE_MIGRATION_TEST_PORT ?? "17655");
const db = new TestDB(database);

export default config({
  conditions: ["@primate/source"],
  migrations: {
    db: process.env.PRIMATE_MIGRATION_TEST_READ_ONLY === "1"
      ? readonly(db)
      : db,
    table: "migration",
  },
  http: {
    host: "127.0.0.1",
    port,
  },
});
