import type { ClientGroup } from "#client/Groups";
import type { Plugin } from "esbuild";

const plugin_client_group = (group: ClientGroup): Plugin => ({
  name: "primate/client/group",
  setup(build) {
    build.onResolve({ filter: /^app:group$/ }, () => ({
      namespace: "primate-client-group",
      path: "group",
    }));
    build.onLoad({ filter: /.*/, namespace: "primate-client-group" }, () => ({
      contents: `export default ${JSON.stringify(group.name)};`,
      loader: "js",
    }));
  },
});

export default plugin_client_group;
