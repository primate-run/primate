import db from "@/config/db";
import p from "pema";
import store from "primate/store";

export default store({
  db,
  schema: {
    id: store.key.primary(p.u32),
    session_id: p.uuid,
    value: p.json(),
  },
  table: "kotlin_session",
});
