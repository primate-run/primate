import svelte from "@primate/svelte";
import app from "primate/app";
import de from "../locales/de-DE.js";
import en from "../locales/en-US.js";

export default app({
  conditions: ["@primate/source"],
  modules: [
    svelte(),
  ],
  i18n: {
    defaultLocale: "en-US",
    locales: {
      "en-US": en,
      "de-DE": de,
    },
  },
});
