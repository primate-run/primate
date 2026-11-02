import route from "primate/route";

export default route({
  get(request) {
    return request.cookies.try("redirect_session") ?? "missing";
  },
});
