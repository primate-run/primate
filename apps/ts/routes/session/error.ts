import session from "@/config/session";
import route from "primate/route";

export default route({
  async get() {
    await session.create({ foo: "bar" });
    throw new Error("after committed session creation");
  },
});
