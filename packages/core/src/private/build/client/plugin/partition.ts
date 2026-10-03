import type { ClientPartition } from "#client/Partitions";
import type { Plugin } from "esbuild";

const plugin_client_partition = (partition: ClientPartition): Plugin => ({
  name: "primate/client/partition",
  setup(build) {
    build.onResolve({ filter: /^app:partition$/ }, () => ({
      namespace: "primate-client-partition",
      path: "partition",
    }));
    build.onLoad(
      { filter: /.*/, namespace: "primate-client-partition" },
      () => ({
        contents: `export default ${JSON.stringify(partition.name)};`,
        loader: "js",
      }),
    );
  },
});

export default plugin_client_partition;
