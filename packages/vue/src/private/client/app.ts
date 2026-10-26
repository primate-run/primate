import type Data from "#client/Data";
import type Payload from "#client/Payload";
import root from "#client/root";
import request from "#request/store";
import client from "@primate/core/client";
import is from "@rcompat/is";

function container() {
  const existing = document.getElementById("app");
  if (!is.null(existing)) return existing;

  const created = document.createElement("div");
  created.id = "app";
  document.body.append(created);
  return created;
}

export default class VueApp {
  static mount(_view: string, data: Data) {
    const interactive = !data.ssr || data.csr;

    if (!interactive) return;

    let app = root[data.ssr ? "ssr" : "csr"](root.toProps(data));
    app.mount(container());

    if (data.csr) {
      const start = () =>
        client.boot<Payload>(
          "vue",
          (next, update) => {
            app.unmount();
            app = root.csr(root.toProps(next, update));
            app.mount(container());
            update?.();
          },
          (url, query) => {
            request.value = { ...request.value, query, url };
          },
          () => app.unmount(),
        );

      if (document.readyState === "loading") {
        window.addEventListener("DOMContentLoaded", start, { once: true });
      } else {
        start();
      }
    }
  }
}
