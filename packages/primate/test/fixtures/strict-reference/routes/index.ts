import route from "primate/route";

export default route({
  get(request) {
    return request.get("runtime value");
  },
});
