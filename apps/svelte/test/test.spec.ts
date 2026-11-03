import test from "@primate/test";
import env from "@rcompat/env";

const browser = test.frontend(import.meta.dirname);

test.case("Lucide icons render from targeted imports", async assert => {
  await using tab = await browser.open();
  await tab.goto("/");
  assert(tab.window.document.querySelectorAll("svg").length).equals(2);
});

test.frontend.style(browser);
test.frontend.imports(browser);
test.frontend.head(browser);

test.case("renders a streamed prop through Svelte await", async assert => {
  if (env.try("CSR") === "0") return;
  await using tab = await browser.open();
  await tab.goto("/");

  (tab.get("#deferred-link").get() as HTMLElement).click();
  const start = Date.now();
  while (!tab.get("#deferred-pending").exists()
    && Date.now() - start < 5000) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert(tab.get("#deferred-pending").exists()).true();
  assert(tab.get("#deferred-ready").exists()).false();

  await tab.waitfor(() => tab.get("#deferred-ready").exists(), 5000);
  assert(tab.get("#deferred-ready").text()).equals("ready");
});
