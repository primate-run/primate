import react from "@primate/react";
import env from "@rcompat/env";
import config from "primate/config";
import de from "../locales/de-DE.ts";
import en from "../locales/en-US.ts";

const ssr = env.try("SSR") !== "0";
const csr = env.try("CSR") !== "0";

export default config({
  client: {
    partitions: {
      public: "/",
      protected: "/bundle-protected/app/",
    },
    routes: {
      "/": "public",
      "/bundle-protected": "protected",
    },
  },
  conditions: ["@primate/runtime", "@primate/source"],
  entrypoints: csr ? { shared: "shared.ts" } : {},
  loaders: { ".txt": "file" },
  modules: [
    react({ ssr, csr }),
  ],
  i18n: {
    defaultLocale: "en-US",
    locales: {
      "en-US": en,
      "de-DE": de,
    },
  },
});
