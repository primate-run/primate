import is from "@rcompat/is";
import type { Module } from "primate";

const messages = new Map<string, string>();

const module: Module = {
  name: "kotlin/error-probe",
  setup({ onError }) {
    onError(error => {
      const key = error.request.query.try("scope")
        ?? error.request.url.pathname;
      messages.set(key, is.error(error.cause)
        ? error.cause.message
        : String(error.cause));
    });
  },
};

function read(key: string) {
  return messages.get(key) ?? null;
}

const error_probe = { module, read };

export default error_probe;
