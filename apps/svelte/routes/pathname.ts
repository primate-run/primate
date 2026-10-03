import Pathname from "@/views/Pathname";
import response from "primate/response";
import route from "primate/route";

let revision = 0;

export default route({
  get(request) {
    if (request.query.has("json-error")) {
      return response.json({ error: "invalid" }, { status: 422 });
    }
    const status = request.query.has("invalid") ? 422 : 200;
    return response.view(Pathname, { revision: ++revision }, { status });
  },
});
