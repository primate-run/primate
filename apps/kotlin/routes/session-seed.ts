import route from "primate/route";
import session from "@/config/session";

export default route({
  async get(request) {
    const exponent = request.query.get("exponent");
    const value = exponent === "18" ? 1e18 : 1e20;
    await session.create({ value });
    return { value };
  },
});
