import p from "pema";
import route from "primate/route";

const Path = p({
  month: p.string,
  slug: p.string,
  year: p.string,
});

export default route({
  post: route.with({ path: Path }, request => {
    const year = request.path.get("year");
    const month = request.path.get("month");
    const slug = request.path.get("slug");
    return `comments:${year}/${month}/${slug}`;
  }),
});
