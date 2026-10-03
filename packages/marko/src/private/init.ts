import type { Init } from "@primate/core/frontend";
import type { Template } from "marko/src/runtime/html/index.js";
import runtime_id from "#runtime-id";

const module: Init<Template> = {
  name: "marko",
  extensions: [".marko"],
  conditions: ["marko"],
  layouts: true,
  client: true,
  async render(component, props, { partition }) {
    const $global = { runtimeId: runtime_id(partition) };
    return { body: (await component.render({ ...props, $global })).toString() };
  },
};

export default module;
