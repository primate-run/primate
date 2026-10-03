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
import root from "#client/root";

class ClientApp {
  start() {
    root.register(partition, async (data: Data) => {
      await frontends[data.frontend]?.mount(data.view, data);
    });
    const hydration = document.getElementById("hydration")?.textContent;

    if (hydration !== undefined) {
      const data = JSON.parse(hydration) as Data;
      if (data.partition === partition) {
        assets.initial(data);
        root.partition(partition);
        frontends[data.frontend]?.mount(data.view, data);
      }
    }
  }
}

new ClientApp().start();
