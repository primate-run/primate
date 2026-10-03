import p from "pema";
import route from "primate/route";

const Path = p({
  slug: p.string,
});

export default route({
  get: route.with({ path: Path }, request => {
    return `rest:${request.path.get("slug")}`;
  }),
});
