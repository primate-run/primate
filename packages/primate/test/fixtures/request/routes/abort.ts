import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    response.abort({ body: "expected", status: 409 });
  },
});
