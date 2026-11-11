import native from "@primate/native";
import python from "@primate/python";
import svelte from "@primate/svelte";
import app from "primate/app";
import de from "../locales/de-DE.ts";
import en from "../locales/en-US.ts";

export default app({
  conditions: ["@primate/source"],
  modules: [
    python(),
    svelte(),
    native(),
  ],
  i18n: {
    defaultLocale: "en-US",
    locales: {
      "en-US": en,
      "de-DE": de,
    },
  },
});
