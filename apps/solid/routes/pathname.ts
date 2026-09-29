import Pathname from "@/views/Pathname";
import response from "primate/response";
import route from "primate/route";

let revision = 0;

export default route({
  get() {
    return response.view(Pathname, { revision: ++revision });
  },
});
