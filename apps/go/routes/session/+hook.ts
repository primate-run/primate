import db from "@/config/session-db";
import route from "primate/route";

export default route.hook(async (request, next) => {
  if (request.query.try("tx") !== "1") return await next(request);

  await using tx = await db.transaction();
  const response = await next(request);
  if (request.query.try("commit") === "1") await tx.commit();
  return response;
});
