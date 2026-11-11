import legacy from "primate/config";
import route from "primate/route";

void legacy;

export default route({
  get(request) {
    return request.get("runtime value");
  },
});
