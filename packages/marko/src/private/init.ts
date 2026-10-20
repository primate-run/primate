import type { Init } from "@primate/core/frontend";
import type { Template } from "marko/src/runtime/html/index.js";
import extract_head from "#head-server";
import runtime_id from "#runtime-id";

const module: Init<Template> = {
  name: "marko",
  extensions: [".marko"],
  conditions: ["marko"],
  layouts: true,
  client: true,
  async render(component, props, { csr, partition }) {
    const $global = { runtimeId: runtime_id(partition) };
    const body = (await component.render({ ...props, $global })).toString();
    return extract_head(body, csr);
  },
};

export default module;
