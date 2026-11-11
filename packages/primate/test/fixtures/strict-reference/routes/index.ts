import core from "@primate/core";
import route from "primate/route";

export default route({
  get() {
    core.logger.deprecate("runtime alias", "supported runtime API");
    return "ok";
  },
});
