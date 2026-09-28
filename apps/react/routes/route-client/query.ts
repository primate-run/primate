import p from "pema";
import route from "primate/route";

const Query = p({ sortBy: p.string });

export default route({
  get: route.with({ query: Query }, request => ({
    sortBy: request.query.get("sortBy"),
  })),
});
