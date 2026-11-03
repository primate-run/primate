import type Data from "#client/Data";
import type Payload from "#client/Payload";
import root from "#client/root";
import request_store from "#request/store";
import client from "@primate/core/client";
import ReactHead from "@primate/react/Head";
import { createElement } from "react";
import { flushSync } from "react-dom";
import RootView from "react:root";

const { body } = globalThis.window.document;
ReactHead.clear();

export default class ReactApp {
  static mount(_view: string, data: Data) {
    const interactive = !data.ssr || data.csr;

    if (!interactive) return;

    const Root = root[data.ssr ? "ssr" : "csr"](
      body,
      createElement(RootView, root.toProps(data)),
    );

    if (data.csr) {
      const start = () =>
        client.boot<Payload>(
          "react",
          (_data, update) => {
            flushSync(() => {
              Root.render(createElement(RootView, root.toProps(_data)));
            });
            update?.();
          },
          (url, query) => request_store.set({
            ...request_store.get(),
            query,
            url,
          }),
          () => {
            Root.unmount();
            ReactHead.clear();
          },
        );

      if (document.readyState === "loading") {
        window.addEventListener("DOMContentLoaded", start, { once: true });
      } else {
        start();
      }
    }
  }
}
