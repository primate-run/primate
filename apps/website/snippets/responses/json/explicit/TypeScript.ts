import response from "primate/response";
import http from "@rcompat/http";
import route from "primate/route";

export default route({
  get() {
    return response.json({ ok: true }, { status: http.Status.CREATED });
  },
});
