import response from "primate/response";
import route from "primate/route";

const server_marker = "SERVER_ONLY_ROUTE_MARKER";

export default route({
  get: () => response.page({ server_marker }),
});
