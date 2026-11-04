import session from "@/config/session";
import route from "primate/route";

export default route({
  async get() {
    return await session.try() ?? null;
  },
});
