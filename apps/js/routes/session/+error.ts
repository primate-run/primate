import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    return response.text("SESSION_ERROR", { status: 500 });
  },
});
