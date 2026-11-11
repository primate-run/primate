import test from "@primate/test";

const browser = test.backend(import.meta.dirname);

test.case("Python source casing does not change the canonical route",
  async assert => {
    await using tab = await browser.open();
    assert(await tab.text("/casepath/route")).equals("python-case");
    assert(await tab.text("/CasePath/Route")).equals("python-case");
  });

test.case("Python session errors propagate through the async route",
  async assert => {
    await using tab = await browser.open();
    const response = await tab.fetch("/session/invalid");
    assert(response.status).equals(500);
    assert(response.headers.get("set-cookie")).equals(null);
  });

test.case("concurrent Python sessions retain their request context",
  async assert => {
    await using tab = await browser.open();
    const responses = await Promise.all(Array.from({ length: 3 }, (_, i) =>
      tab.fetch(`/session/create?foo=python-${i}`)));
    assert(new Set(responses.map(r => r.headers.get("set-cookie"))).size)
      .equals(3);
    for (const [i, response] of responses.entries()) {
      assert(response.status).equals(200);
      assert(await response.json()).equals({ foo: `python-${i}` });
    }
  });

test.case("async", async assert => {
  await using tab = await browser.open();
  assert(await tab.text("/async ")).equals("Hi from async");
});

test.case("uses in-tree Python SDK wheel", async assert => {
  await using tab = await browser.open();
  assert(await tab.text("/packages/source"))
    .equals("emfs:/tmp/primate_run-0.7.0-py3-none-any.whl");
});
