import type DB from "@primate/core/db/DB";

export default async function create(db: DB) {
  await db.schema.create("migrated", { name: "id", generate: false }, {
    id: "u32",
  });
}
