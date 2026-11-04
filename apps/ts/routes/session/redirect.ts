import session from "@/config/session";
import response from "primate/response";
import route from "primate/route";

export default route({
  async get() {
    await session.create({ foo: "bar" });
    return response.redirect("/session/get");
  },
});
