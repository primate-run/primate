import core from "@primate/core";
import config from "@primate/core/config";

/** @deprecated Import the application factory from `primate/app`. */
const legacy = new Proxy(config, {
  apply(target, this_arg, args) {
    core.logger.deprecate("primate/config", "primate/app");
    return Reflect.apply(target, this_arg, args);
  },
});

export default legacy;
