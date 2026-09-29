import svelte from "@primate/svelte";
import type { Module } from "primate";
import config from "primate/config";
import de from "../locales/de-DE.ts";
import en from "../locales/en-US.ts";

const early_error: Module = {
  name: "early-error-test",
  setup({ onHandle }) {
    onHandle(async (request, next) => {
      if (request.url.pathname.endsWith("pre-routing-error")) {
        throw new Error("PRE_ROUTING_ERROR");
      }
      return next(request);
    });
  },
};

export default config({
  modules: [
    early_error,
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
