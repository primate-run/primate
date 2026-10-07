// @ts-expect-error esbuild vfs
import stamp from "server:stamp";
// @ts-expect-error esbuild vfs
(0, () => stamp)();
// @ts-expect-error esbuild vfs
import * as frontends from "app:frontends";
// @ts-expect-error esbuild vfs
import partition from "app:partition";
import type Data from "#client/Data";
import assets from "#client/assets";
import { set as set_modules } from "#client/modules";
import root from "#client/root";
import is from "@rcompat/is";

class ClientApp {
  async start() {
    root.register(partition, async (data: Data) => {
      await frontends[data.frontend]?.mount(data.view, data);
    });
    const hydration = document.getElementById("hydration")?.textContent;

    if (is.defined(hydration)) {
      const data = JSON.parse(hydration) as Data;
      if (data.partition === partition) {
        set_modules(data.modules);
        await assets.initial(data);
        root.partition(partition);
        root.group(data.group);
        frontends[data.frontend]?.mount(data.view, data);
      }
    }
  }
}

new ClientApp().start();
