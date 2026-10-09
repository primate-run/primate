import config from "primate/config";
import db from "./db.ts";

export default config({
  migrations: {
    table: "migration",
    db,
  },
});
