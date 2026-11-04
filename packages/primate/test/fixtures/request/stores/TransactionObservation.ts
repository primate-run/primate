import db from "../config/db";
import p from "pema";
import store from "primate/store";

export default store({
  table: "transaction_observation",
  db,
  schema: {
    id: store.key.primary(p.string, { generate: false }),
    count: p.u32,
  },
});
