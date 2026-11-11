import app from "primate/app";
import db from "./db.ts";

export default app({
  migrations: {
    table: "migration",
    db,
  },
});
