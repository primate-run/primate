import test from "@primate/test";
import env from "@rcompat/env";

const browser = test.frontend(import.meta.dirname);
const csr = env.try("CSR") !== "0";

test.frontend.imports(browser);
test.frontend.head(browser);

for (const [name, hash, expected] of [
  ["encoded", "a%2Fb.txt", "a/b.txt"],
  ["missing", "missing", undefined],
  ["malformed", "%ZZ", undefined],
] as const) {
  test.case(`${name} hash is safe on the current page`, async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/");
    const window = tab.window;
    let scrolled: string | undefined;
    window.HTMLElement.prototype.scrollIntoView = function () {
      scrolled = this.id;
    };

    await tab.click(`#${name}-hash`);
    await tab.waitfor(() => window.location.hash === `#${hash}`);

    assert(window.location.hash).equals(`#${hash}`);
    assert(scrolled).equals(expected);
  });
}

test.case("missing hash completes routed navigation", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  let updates = 0;
  window.addEventListener("updated", () => updates++);

  await tab.click("#route-missing-hash");
  await tab.waitfor(() => updates === 1);

  assert(tab.pathname()).equals("/hash");
  assert(window.location.hash).equals("#missing");
});

test.case("top hash scrolls to the document start", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  let scrolled = false;
  window.scrollTo = () => scrolled = true;

  await tab.click("#top-hash");
  await tab.waitfor(() => window.location.hash === "#top");

  assert(scrolled).true();
});

test.case("forward restores a hash in a scroll pane", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  const pane = window.document.querySelector("#hash-scroll")!;
  // Happy DOM has no layout engine; emulate scrollIntoView's pane effect.
  window.HTMLElement.prototype.scrollIntoView = function () {
    if (this.id === "b") pane.scrollTop = 100;
    if (this.id === "c") pane.scrollTop = 200;
  };

  await tab.click("#hash-b");
  assert(pane.scrollTop).equals(100);
  await tab.click("#hash-c");
  assert(pane.scrollTop).equals(200);

  await tab.back();
  await tab.waitfor(() => window.location.hash === "#b");
  assert(pane.scrollTop).equals(100);

  await tab.forward();
  await tab.waitfor(() => window.location.hash === "#c");
  assert(pane.scrollTop).equals(200);
});

test.case("forward restores the destination window hash", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  let scrolled: string | undefined;
  window.HTMLElement.prototype.scrollIntoView = function () {
    scrolled = this.id;
  };

  await tab.click("#window-hash-b");
  assert(scrolled).equals("window-b");
  await tab.click("#window-hash-c");
  assert(scrolled).equals("window-c");

  await tab.back();
  await tab.waitfor(() => window.location.hash === "#window-b");
  assert(scrolled).equals("window-b");

  await tab.forward();
  await tab.waitfor(() => window.location.hash === "#window-c");
  assert(scrolled).equals("window-c");
});

test.case("same-path redirect restores both directions", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/same-path-history");
  assert(tab.get("#same-path-value").text()).equals("A");

  await tab.click("button");
  await tab.waitfor(() => tab.get("#same-path-value").text() === "B");

  await tab.back();
  await tab.waitfor(() => tab.get("#same-path-value").text() === "A");

  await tab.forward();
  await tab.waitfor(() => tab.get("#same-path-value").text() === "B");
});
