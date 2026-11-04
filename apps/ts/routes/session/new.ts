import session from "@/config/session";
import route from "primate/route";

export default route({
  async get() {
    if (!session.exists) return "no session";

    return {
      id: session.id,
      ...await session.get(),
    };
  },
});
