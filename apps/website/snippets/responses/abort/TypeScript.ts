import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    response.abort({ body: "Not Found", status: 404 });
  },
});
