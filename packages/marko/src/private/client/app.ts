import type Data from "#client/Data";
import type Payload from "#client/Payload";
import * as head from "#head";
import root from "#client/root";
import request from "#request/store";
import runtime_id from "#runtime-id";
import type I18NModule from "#I18NModule";
import HeadView from "#tags/Head";
import HeadClientView from "#tags/HeadClient";
import client from "@primate/core/client";
import type { Dict } from "@rcompat/type";
import RootView from "marko:root";
import { run } from "marko/debug/dom";
import is from "@rcompat/is";

head.initialize();

type Instance = {
  update?: (input: Dict) => void;
  destroy?: () => void;
};

export default class MarkoApp {
  static mount(_: string, data: Data) {
    const interactive = !data.ssr || data.csr;

    if (!interactive) return;

    let instance: Instance | undefined;
    let current = data;

    const key = (next: Data) => `${next.views.join("\0")}\0${next.request.url}`;

    const render = (next: Data, remount: boolean = false) => {
      if (remount || is.undefined(instance)) head.reset();
      current = next;
      const props = {
        ...root.toProps(next),
        $global: { runtimeId: runtime_id(next.partition) },
      };

      if (!remount && is.defined(instance)) {
        instance.update?.(props);
        return;
      }

      instance?.destroy?.();
      document.body.replaceChildren();
      // Marko's DOM renderer cannot mount dynamic content inside <template>.
      Object.assign(HeadView as object, HeadClientView as object);
      instance = (RootView as any).mount(props, document.body);
      // Drain mount updates before a deferred value queues another render.
      run();
    };

    const invalidate = () => render(current, true);

    const mods: I18NModule[] = (globalThis as any).__primate_i18n__ ?? [];
    for (const mod of mods) {
      mod.invalidate(invalidate);
    }

    if (!data.ssr) {
      render(data, true);
    }

    if (data.csr) {
      const start = () =>
        client.boot<Payload>(
          "marko",
          (next, update) => {
            const remount = key(next) !== key(current);
            render(next, remount || is.undefined(instance));
            update?.();
          },
          (url, query) => {
            request.set({
              cookies: request.cookies,
              headers: request.headers,
              query,
              url,
            });
          },
          () => {
            instance?.destroy?.();
            instance = undefined;
            document.body.replaceChildren();
            for (const mod of mods) mod.invalidate(() => undefined);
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
