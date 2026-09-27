import Hash from "@/views/Hash";
import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    return response.view(Hash);
  },
});
