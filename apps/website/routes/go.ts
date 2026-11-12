import response from "primate/response";
import route from "primate/route";

export default route({
  get(request) {
    return request.query.try("go-get") === "1"
      ? response.page({}, { template: "go.html" })
      : response.redirect("/docs/go");
  },
});
