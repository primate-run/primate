import Session from "@/stores/Session";
import route from "primate/route";

export default route({
  async get() {
    return { count: await Session.count() };
  },
});
