import db from "@/config/session-db";
import session from "@/config/session";
import route from "primate/route";

export default route({
  async get(request) {
    {
      await using tx = await db.transaction();
      const operation = request.query.try("operation");
      if (operation === "set") await session.set({ foo: "updated" });
      if (operation === "destroy" || operation === "replace") {
        await session.destroy();
      }
      if (operation === "replace") await session.create({ foo: "replaced" });
      if (request.query.try("commit") === "1") await tx.commit();
    }
    return await session.try() ?? null;
  },
});
