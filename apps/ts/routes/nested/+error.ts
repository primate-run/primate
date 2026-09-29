import response from "primate/response";
import route from "primate/route";

export default route({
  get: () => response.text("NESTED_PRE_ROUTING_ERROR", { status: 500 }),
});
