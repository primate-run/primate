import response from "primate/response";
import route from "primate/route";

export default route({
  get(request) {
    if (request.url.pathname.startsWith("/api/")) {
      return response.json({ error: "Internal error" }, { status: 500 });
    }
    if (request.url.pathname === "/pre-routing-error") {
      return response.text("BRANDED_PRE_ROUTING_ERROR", { status: 500 });
    }
    return response.error();
  },
});
