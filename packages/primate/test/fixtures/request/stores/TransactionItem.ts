import db from "../config/db";
import p from "pema";
import store from "primate/store";

export default store({
  table: "transaction_item",
  db,
  schema: {
    id: store.key.primary(p.string, { generate: false }),
    value: p.string,
  },
});
