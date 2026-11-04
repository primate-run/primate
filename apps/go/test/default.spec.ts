import test from "@primate/test";

const browser = test.backend(import.meta.dirname);

test.case("Go source casing yields lowercase routes", async assert => {
  await using tab = await browser.open();
  assert(await tab.text("/casepath/route")).equals("go-case");
  assert(await tab.text("/CasePath/Route")).equals("go-case");
});

test.case("Go session errors propagate through async routes", async assert => {
  await using tab = await browser.open();
  const response = await tab.fetch("/session/invalid");
  assert(response.status).equals(500);
  assert(response.headers.get("set-cookie")).equals(null);
});

test.case("concurrent Go session routes retain their request context",
  async assert => {
    await using tab = await browser.open();
    const responses = await Promise.all(Array.from({ length: 3 }, (_, i) =>
      tab.fetch(`/session/create?foo=go-${i}`)));
    const cookies = responses.map(response =>
      response.headers.get("set-cookie"));
    assert(new Set(cookies).size).equals(3);
    for (const [i, response] of responses.entries()) {
      assert(response.status).equals(200);
      assert(await response.json()).equals({ foo: `go-${i}` });
    }
  });

test.case("Go timer resumes under the matching SQLite session transaction",
  async assert => {
    await using tab = await browser.open();
    const requests = ["A", "B"].map(value =>
      tab.fetch(`/session/create?foo=${value}&tx=1&commit=1`));
    const responses = await Promise.all(requests);
    for (const [index, response] of responses.entries()) {
      assert(response.status).equals(200);
      assert(await response.json()).equals({ foo: ["A", "B"][index] });
      const cookie = response.headers.get("set-cookie")!;
      const read = await tab.fetch("/session/get", {
        headers: { Cookie: cookie.split(";")[0] },
      });
      assert(await read.json()).equals({ foo: ["A", "B"][index] });
    }

    const rolled_back = await tab.fetch("/session/create?foo=C&tx=1");
    assert(rolled_back.status).equals(200);
    assert(rolled_back.headers.get("set-cookie")).equals(null);
  });
