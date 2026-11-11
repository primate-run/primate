import route from "primate/route";

export default route({
  get(request) {
    return request.context.get("foo");
  },
});
