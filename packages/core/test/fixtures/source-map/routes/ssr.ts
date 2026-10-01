import Fail from "../views/Fail.svelte";
import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    return response.view(Fail);
  },
});
