import type { Module } from "@primate/core";
import svelte from "@primate/svelte";
import config from "primate/config";

const errors: Module = {
  name: "source-map-errors",
  setup({ onError }) {
    onError(({ frames, phase }) => {
      console.log(`SOURCE_MAP_ERROR ${JSON.stringify({ frames, phase })}`);
    });
  },
};

export default config({
  build: {
    external: ["external-marker"],
  },
  conditions: ["@primate/source"],
  http: {
    host: "127.0.0.1",
    port: Number(process.env.PRIMATE_SOURCE_MAP_PORT ?? "17656"),
  },
  modules: [errors, svelte({ csr: false })],
});
