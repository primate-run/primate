import test from "@primate/test";
import http from "@rcompat/http";

const browser = test.backend(import.meta.dirname);

test.backend.async(browser);

test.case("PascalCase sources use lowercase routes, not kebab aliases",
  async assert => {
    await using tab = await browser.open();
    assert(await tab.text("/pascaldir")).equals("index");
    assert(await tab.text("/PascalDir/INDEX")).equals("index");
    assert(await tab.text("/pascaldir/extendedroute"))
      .equals("extendedroute");
    assert(await tab.text("/pascaldir/extended-route"))
      .equals("extended-route");
    assert(await tab.json("/PASCALDIR/MiXeD"))
      .equals({ value: "MiXeD" });
  });

test.case("session Store joins the same SQLite transaction", async assert => {
  await using tab = await browser.open();
  const rolled_back = await tab.fetch("/session/tx-create");
  assert(rolled_back.status).equals(200);
  assert(rolled_back.headers.get("set-cookie")).equals(null);

  const committed = await tab.fetch("/session/tx-create?commit=1");
  assert(committed.status).equals(200);
  assert(committed.headers.get("set-cookie")?.includes("session_id="))
    .true();
});

test.case("SQLite session updates and lifecycle honor rollback and commit",
  async assert => {
    await using tab = await browser.open();
    const created = await tab.fetch("/session/create");
    const incoming = created.headers.get("set-cookie")!.split(";")[0];
    const fetch = (operation: string, commit: boolean) => tab.fetch(
      `/session/tx-lifecycle?operation=${operation}&commit=${Number(commit)}`,
      { headers: { Cookie: incoming } },
    );

    const changed = await fetch("set", false);
    assert(await changed.json()).equals({ foo: "bar" });
    assert(changed.headers.get("set-cookie")).equals(null);

    const deleted = await fetch("destroy", false);
    assert(await deleted.json()).equals({ foo: "bar" });
    assert(deleted.headers.get("set-cookie")).equals(null);

    const replaced = await fetch("replace", false);
    assert(await replaced.json()).equals({ foo: "bar" });
    assert(replaced.headers.get("set-cookie")).equals(null);

    const updated = await fetch("set", true);
    assert(await updated.json()).equals({ foo: "updated" });
    assert(updated.headers.get("set-cookie")).equals(null);

    const committed = await fetch("replace", true);
    assert(await committed.json()).equals({ foo: "replaced" });
    assert(committed.headers.get("set-cookie")?.includes("session_id="))
      .true();
  });

test.case("SQL commit or rollback determines error-response cookie",
  async assert => {
    await using tab = await browser.open();
    const rolled_back = await tab.fetch("/session/tx-error");
    assert(rolled_back.status).equals(500);
    assert(rolled_back.headers.get("set-cookie")).equals(null);

    const committed = await tab.fetch("/session/tx-error?commit=1");
    assert(committed.status).equals(500);
    const cookie = committed.headers.get("set-cookie");
    assert(cookie?.includes("session_id=")).true();
    const read = await tab.fetch("/session/get", {
      headers: { Cookie: cookie!.split(";")[0] },
    });
    assert(await read.json()).equals({ foo: "committed" });
  });

test.case("/no-head", async assert => {
  await using tab = await browser.open();
  const get = await tab.fetch("/no-head");
  const head = await tab.fetch("/no-head", { method: "HEAD" });
  assert(head.status).equals(200);
  assert(head.headers.get("content-length")).equals(
    get.headers.get("content-length"),
  );
});

test.case("/has-head uses bespoke handler", async assert => {
  await using tab = await browser.open();
  const res = await tab.fetch("/has-head", { method: "HEAD" });
  assert(res.status).equals(200);
  assert(res.headers.get("x-custom")).equals("bespoke");
});

test.case("/post-only returns 404 on HEAD", async assert => {
  await using tab = await browser.open();
  const res = await tab.fetch("/post-only", { method: "HEAD" });
  assert(res.status).equals(404);
});

test.case("i18n with", async assert => {
  await using tab = await browser.open();
  // active locale on the server is en-US, but with("de") should override it
  assert(await tab.text("/i18n/with"))
    .equals("Hallo John, möchten Sie 5 Äpfel?");
});

test.case("i18n with-unknown-locale", async assert => {
  await using tab = await browser.open();
  const response = await tab.fetch("/i18n/with-unknown-locale");
  assert(response.status).equals(http.Status.INTERNAL_SERVER_ERROR);
});

test.case("responses preserve repeated Set-Cookie headers", async assert => {
  await using tab = await browser.open();
  const expected = [
    "first=one; Path=/",
    "second=two; Path=/",
  ];

  const direct = await tab.fetch("/response/cookies");
  assert(direct.headers.getSetCookie()).equals(expected);

  const view = await tab.fetch("/response/view-cookies");
  assert(view.headers.getSetCookie()).equals(expected);

  const navigation = await tab.fetch("/response/view-cookies", {
    headers: { Accept: http.MIME.APPLICATION_JSON },
  });
  assert(navigation.headers.getSetCookie()).equals(expected);
});

test.ended(async () => {
  await browser.close();
});
