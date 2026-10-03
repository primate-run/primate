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
    const toplevel = request.query.has("top-level") ? "TopLevel/" : "";
    return response.view(`RouteClient/${toplevel}JSON.vue`);
  },
  post: route.with(
    { contentType: "application/json", body: Body },
    request => request.body.json(),
  ),
});
