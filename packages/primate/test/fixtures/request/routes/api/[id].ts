import p from "pema";
import route from "primate/route";

const Body = p({ name: p.string });
const Path = p({ id: p.string });
const Query = p({ tag: p.string });

export default route({
  post: route.with({
    body: Body,
    contentType: "application/json",
    path: Path,
    query: Query,
  }, async request => ({
    body: await request.body.json(),
    cookie: request.cookies.get("session"),
    header: request.headers.get("x-request-id"),
    path: request.path.get("id"),
    query: request.query.get("tag"),
    route_hook: request.context.get("route-hook"),
    starts: request.context.get("starts"),
  })),
});
