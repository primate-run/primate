import session from "@/config/session";
import route from "primate/route";

export default route({
  async get() {
    await session.create({ user_id: 42 });
    return await session.get();
  },
});
