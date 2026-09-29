import type Data from "#client/Data";
import type Payload from "#client/Payload";
import type { RootProps } from "#client/root";
import root from "#client/root";
import request from "#request/store";
import client from "@primate/core/client";
import RootView from "svelte:root";
import { unmount } from "svelte";

type MountedRoot = {
  p: RootProps;
};

export default class SvelteApp {
  static mount(_view: string, data: Data) {
    const interactive = !data.ssr || data.csr;

    if (!interactive) return;

    const Root = root[data.ssr ? "ssr" : "csr"](RootView, {
      props: { p: root.toProps(data) },
      target: document.body,
    }) as MountedRoot;

    if (data.csr) {
      const start = () =>
        client.boot<Payload>(
          "svelte",
          (_data, update) => {
            Root.p = { ...root.toProps(_data), update };
          },
          (url, query) => request.update(value => ({ ...value, query, url })),
          () => {
            void unmount(Root);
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
