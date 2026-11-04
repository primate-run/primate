import test from "@primate/test";

const browser = test.backend(import.meta.dirname);

test.case("async", async assert => {
  await using tab = await browser.open();
  assert(await tab.text("/async ")).equals("Hi from async");
});

test.case("uses in-tree Python SDK wheel", async assert => {
  await using tab = await browser.open();
  assert(await tab.text("/packages/source"))
    .equals("emfs:/tmp/primate_run-0.6.2-py3-none-any.whl");
});
