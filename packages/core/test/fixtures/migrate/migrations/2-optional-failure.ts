import app from "../config/app.ts";

export default app.migrate({
  id: "a0000002",
  parents: ["a0000001"],
  run() {
    if (process.env.PRIMATE_MIGRATION_TEST_FAIL === "1") {
      throw new Error("fixture migration failed");
    }
  },
});
