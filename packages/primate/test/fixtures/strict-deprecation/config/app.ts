import type { Setup } from "@primate/core";
import core from "@primate/core";
import config from "primate/config";

core.logger.deprecate("legacy config", "supported config");

export default config({
  modules: [{
    name: "strict-deprecation",
    setup({ onBuild }: Setup) {
      onBuild(async app => {
        await Promise.resolve();
        app.log.deprecate("legacy build hook", "supported build hook");
      });
    },
  }],
});
