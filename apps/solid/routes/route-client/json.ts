import View from "@/views/RouteClient/JSON";
import TopLevel from "@/views/RouteClient/TopLevel/JSON";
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
    return response.view(request.query.has("top-level") ? TopLevel : View);
  },
  post: route.with(
    { contentType: "application/json", body: Body },
    async request => request.body.json(),
  ),
});
