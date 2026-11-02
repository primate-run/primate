import config from "primate/config";

export default config({
  entrypoints: {
    custom: "app.ts",
    css: "app.css",
  },
  http: {
    host: "127.0.0.1",
    port: 19_301,
  },
});
