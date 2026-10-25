import http from "@rcompat/http";
import response from "primate/response";
import route from "primate/route";

export default route({
  get(request) {
    return response.error({
      status: http.Status.INTERNAL_SERVER_ERROR,
    });
  },
});
