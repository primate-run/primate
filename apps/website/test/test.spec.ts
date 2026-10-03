import test from "@primate/test";
import env from "@rcompat/env";

const browser = test.setup(import.meta.dirname);
const csr = env.try("CSR") !== "0";

test.ended(() => browser.close());

const description = (document: Document) => document.head
  .querySelector('meta[name="description"]')?.getAttribute("content");

test.case("website metadata renders and follows navigation", async assert => {
  await using tab = await browser.open();
  await tab.goto("/");
  const { document } = tab.window;

  assert(document.title).equals("Primate — The Universal Web Framework");
  assert(description(document)).equals(
    "The universal web framework — The Universal Web Framework",
  );
  assert(document.head.querySelectorAll('meta[name="description"]').length)
    .equals(1);
  assert(document.body.querySelector('meta[name="description"]')).equals(null);

  if (!csr) return;

  await tab.click('a[href="/blog"]');
  await tab.waitfor(() => document.title === "Primate — Blog");
  assert(description(document)).equals("The universal web framework — Blog");
  assert(document.head.querySelectorAll('meta[name="description"]').length)
    .equals(1);

  await tab.back();
  await tab.waitfor(() =>
    document.title === "Primate — The Universal Web Framework");
  assert(description(document)).equals(
    "The universal web framework — The Universal Web Framework",
  );
  assert(document.head.querySelectorAll('meta[name="description"]').length)
    .equals(1);
});
