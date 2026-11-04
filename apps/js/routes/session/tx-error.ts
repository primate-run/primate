import db from "@/config/session-db";
import session from "@/config/session";
import route from "primate/route";

export default route({
  async get(request) {
    {
      await using tx = await db.transaction();
      await session.create({ foo: "committed" });
      if (request.query.try("commit") === "1") await tx.commit();
    }
    throw new Error("failure after transaction end");
  },
});
