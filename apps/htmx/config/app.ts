import htmx from "@primate/htmx";
import app from "primate/app";

export default app({
  conditions: ["@primate/source"],
  modules: [
    htmx({
      templates: {
        engine: "mustache",
      },
    }),
  ],
});
