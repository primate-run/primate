import config from "../../../../src/public/config.ts";
import TestDB from "./TestDB.ts";

const database = process.env.PRIMATE_MIGRATION_TEST_DB ?? "./migration.db";
const port = Number(process.env.PRIMATE_MIGRATION_TEST_PORT ?? "17655");

export default config({
  conditions: ["@primate/source"],
  db: {
    migrations: {
      autoapply: process.env.PRIMATE_MIGRATION_TEST_AUTOAPPLY === "1",
      db: new TestDB(database),
      table: "migration",
    },
  },
  http: {
    host: "127.0.0.1",
    port,
  },
});
