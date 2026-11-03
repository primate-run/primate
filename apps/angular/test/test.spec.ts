import test from "@primate/test";
import env from "@rcompat/env";

const browser = test.frontend(import.meta.dirname);

if (env.try("CSR") !== "0") {
  test.case("Angular uses production change detection in client tests",
    async assert => {
      await using tab = await browser.open();
      await tab.goto("/");
      const window = tab.window as typeof tab.window & { ngDevMode?: boolean };
      assert(window.ngDevMode).equals(false);
    });
}
