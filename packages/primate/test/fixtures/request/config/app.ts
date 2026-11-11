import type { Module } from "primate";
import config from "primate/config";

let starts = 0;

const lifecycle: Module = {
  name: "test-lifecycle",
  setup({ onHandle, onServe }) {
    onServe(() => { starts++; });
    onHandle(async (request, next) => {
      if (request.url.pathname === "/handle-error") {
        throw new Error("handle failed");
      }
      request.context.set("starts", starts);
      const response = await next(request);
      response.headers.set("x-handle-hook", "yes");
      return response;
    });
  },
};

export default config({ modules: [lifecycle] });
