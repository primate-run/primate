import p from "pema";
import route from "primate/route";

export default route({
  get: route.with({ path: p({ UserID: p.string }) }, request => ({
    value: request.path.get("UserID"),
  })),
});
