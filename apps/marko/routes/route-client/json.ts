import p from "pema";
import response from "primate/response";
import route from "primate/route";

const Body = p({
  foo: p.string.optional(),
  label: p.string.min(3).optional(),
  notifications: p({
    enabled: p.boolean,
    channels: p.array(p.string),
    preferences: p({
      desktop: p.boolean,
      bell: p.boolean,
      mode: p.string.min(3),
    }),
  }).optional(),
});

export default route({
  get(request) {
    return request.query.has("top-level")
      ? response.view("RouteClient/TopLevel/JSON.marko", {
        result: JSON.stringify({ foo: "bar" }),
      })
      : response.view("RouteClient/JSON.marko");
  },
  post: route.with(
    { contentType: "application/json", body: Body },
    async request => request.body.json(),
  ),
});
