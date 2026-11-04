import test from "@primate/test";
import http from "@rcompat/http";

const browser = test.backend(import.meta.dirname);

test.backend.async(browser);

test.case("session cookies survive redirects and errors after autocommit",
  async assert => {
    await using tab = await browser.open();
    const redirect = await tab.fetch("/session/redirect", {
      redirect: "manual",
    });
    assert(redirect.status).equals(302);
    assert(redirect.headers.get("set-cookie")?.includes("session_id="))
      .true();

    const failed = await tab.fetch("/session/error");
    assert(failed.status).equals(500);
    assert(failed.headers.get("set-cookie")?.includes("session_id="))
      .true();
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

test.case("specific dynamic route wins over rest route", async assert => {
  await using tab = await browser.open();
  const path = "/routing/2026/09/some-post/comments";
  const response = await tab.fetch(path, { method: "POST" });
  assert(response.status).equals(200);
  assert(await response.text()).equals("comments:2026/09/some-post");

  // Path specificity is resolved before selecting an HTTP method. The
  // GET-only rest route must not handle this exact, more-specific path.
  assert((await tab.fetch(path)).status).equals(404);
});

test.case("rest route handles failed dynamic subtree", async assert => {
  await using tab = await browser.open();
  assert(await tab.text("/routing/2026/09/some-post"))
    .equals("rest:2026/09/some-post");
});

test.case("form entries preserve repeated fields", async assert => {
  await using tab = await browser.open();
  const body = new URLSearchParams([
    ["categoryIds", "a"],
    ["other", "value"],
    ["categoryIds", "b"],
  ]);
  const response = await tab.fetch("/body/form-entries", {
    body,
    method: "POST",
  });

  assert(await response.json()).equals([
    ["categoryIds", "a"],
    ["other", "value"],
    ["categoryIds", "b"],
  ]);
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
  assert(response.status).equals(http.Status.NOT_FOUND);
});

test.case("pre-routing errors use the app error route", async assert => {
  await using tab = await browser.open();
  const response = await tab.fetch("/pre-routing-error");
  assert(response.status).equals(http.Status.INTERNAL_SERVER_ERROR);
  assert(await response.text()).equals("BRANDED_PRE_ROUTING_ERROR");
});

test.case("pre-routing errors use the nearest error route", async assert => {
  await using tab = await browser.open();
  const response = await tab.fetch("/nested/pre-routing-error");
  assert(response.status).equals(http.Status.INTERNAL_SERVER_ERROR);
  assert(await response.text()).equals("NESTED_PRE_ROUTING_ERROR");
});

test.case("pre-routing API errors retain app policy", async assert => {
  await using tab = await browser.open();
  const response = await tab.fetch("/api/pre-routing-error");
  assert(response.status).equals(http.Status.INTERNAL_SERVER_ERROR);
  assert(response.headers.get("content-type"))
    .equals(http.MIME.APPLICATION_JSON);
  assert(await response.json()).equals({ error: "Internal error" });
});

test.ended(async () => {
  await browser.close();
});
