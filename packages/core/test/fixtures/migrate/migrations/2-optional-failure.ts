import type DB from "@primate/core/db/DB";

export default async function optional_failure(_db: DB) {
  if (process.env.PRIMATE_MIGRATION_TEST_FAIL === "1") {
    throw new Error("fixture migration failed");
  }
}
