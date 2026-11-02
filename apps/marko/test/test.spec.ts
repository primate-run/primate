import test from "@primate/test";
import env from "@rcompat/env";

const browser = test.frontend(import.meta.dirname);
const csr = env.try("CSR") !== "0";
const ssr = env.try("SSR") !== "0";

test.frontend.style(browser);

test.case("CSR-disabled Head emits no client runtime", async assert => {
  if (!(ssr && !csr)) return;
  await using tab = await browser.open();
  const static_html = await tab.text("/");

  assert(static_html.includes("<script")).false();
  assert(static_html.includes("data-primate-marko-head")).false();
  assert(static_html.includes('name=layout content="global layout"')).true();

  const interactive_html = await tab.text("/pathname");
  assert(interactive_html.includes("<script")).true();
  assert(interactive_html.includes("data-primate-marko-head")).false();
});

test.case("preserves await across sibling mount state", async assert => {
  if (!csr) return;
  await using tab = await browser.open();
  await tab.goto("/props");
  await tab.waitfor(() => tab.get("#mounted-state").text() === "mounted");

  const link = tab.window.document.createElement("a");
  link.id = "deferred-state-link";
  link.href = "/deferred-state";
  tab.window.document.body.append(link);
  await tab.click("#deferred-state-link");
  await tab.waitfor(() => tab.get("#deferred-state-pending").exists());
  assert(tab.get("#mounted-state").text()).equals("mounted");

  await tab.window.fetch("/resolve-deferred-state");

  await tab.waitfor(() => tab.get("#deferred-state-ready").exists(), 5000);
  assert(tab.get("#mounted-state").text()).equals("mounted");
  assert(tab.get("#deferred-state-ready").text()).equals("ready");
});

test.case("style module", async assert => {
  await using tab = await browser.open();
  await tab.goto("/style-module");
  const color = tab.window.getComputedStyle(tab.get("#hello").get()).color;
  assert(color).equals("red");
  const foo = tab.window.getComputedStyle(tab.get("#hello-foo").get()).color;
  assert(foo).equals("orange");
});

test.case("Head renders metadata outside the body", async assert => {
  await using tab = await browser.open();
  await tab.goto("/pathname");
  const { document } = tab.window;

  assert(document.title).equals("Pathname head");
  assert(document.head.querySelectorAll("title").length).equals(1);
  assert(document.head.querySelector('meta[name="description"]')?.getAttribute(
    "content",
  )).equals("Pathname description");
  assert(document.head.querySelectorAll('meta[name="description"]').length)
    .equals(1);
  assert(document.body.querySelector('meta[name="description"]')).equals(null);
  assert(document.head.querySelector('link[rel="canonical"]')?.getAttribute(
    "href",
  )).equals("https://primate.run/pathname");
  assert(document.head.querySelectorAll('meta[name="layout"]').length)
    .equals(1);
  assert(document.head.querySelector("#head-template-text")?.textContent)
    .equals('const end = "</template>";');
  assert(document.body.querySelector("#head-template-text")).equals(null);

  if (ssr) {
    const html = await (await tab.fetch(tab.window.location.pathname)).text();
    assert([...html.matchAll(/<title(?=[\s>])/gu)].length).equals(1);
    assert([
      ...html.matchAll(
        /<meta(?=[^>]*\bname=(?:"description"|description)(?=[\s>]))/gu,
      ),
    ].length).equals(1);
    const templates = [...html.matchAll(
      /<template(?=[^>]*data-primate-marko-head)[^>]*>([\s\S]*?)<\/template>/gu,
    )];
    assert(templates.length).equals(csr ? 2 : 0);
    assert(templates.every(match => match[1] === "")).true();
  }
});

test.case("Head updates and removes stale metadata", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/pathname");
  const { document } = tab.window;
  await tab.click("#next");
  await tab.waitfor(() => document.title === "Pathnamed head");

  assert(document.head.querySelector('meta[name="description"]')?.getAttribute(
    "content",
  )).equals("Pathnamed description");
  assert(document.head.querySelector('link[rel="canonical"]')?.getAttribute(
    "href",
  )).equals("https://primate.run/pathnamed");
  assert(document.head.querySelector('meta[name="pathname-only"]'))
    .equals(null);

  await tab.back();
  await tab.waitfor(() => document.title === "Pathname head");
  assert(document.head.querySelector('meta[name="pathname-only"]')).not.null();

  await tab.click("#public-refresh");
  await tab.waitfor(() => document.documentElement.dataset.refresh === "true");
  assert(document.title).equals("Pathname head");
  assert(document.head.querySelector('meta[name="description"]')).not.null();

  await tab.click('a[href="/"]');
  await tab.waitfor(() => document.title === "Primate app");
  assert(document.head.querySelector('meta[name="description"]')).equals(null);
  assert(document.head.querySelector('meta[name="layout"]')).not.null();
});
