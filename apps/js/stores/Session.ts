import p from "pema";
import db from "@/config/session-db";
import store from "primate/store";

export default store({
  table: "session",
  db,
  schema: {
    id: store.key.primary(p.u32),
    session_id: p.uuid,
    foo: p.string,
  },
});
