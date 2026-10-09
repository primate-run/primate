import app from "../config/app.ts";

export default app.migrate({
  id: "a0000001",
  parents: [],
  async run(db) {
    await db.schema.create("migrated", { name: "id", generate: false }, {
      id: "u32",
    });
  },
});
