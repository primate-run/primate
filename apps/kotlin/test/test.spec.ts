import test from "@primate/test";
import fs from "@rcompat/fs";
import is from "@rcompat/is";

const browser = test.setup(import.meta.dirname);

function cookie(response: Response) {
  return response.headers.get("set-cookie")?.split(";")[0];
}

async function session(
  tab: Awaited<ReturnType<typeof browser.open>>,
  action: string,
  scope: string,
  session_cookie?: string,
) {
  const response = await tab.fetch(
    `/session?action=${action}&scope=${scope}`,
    {
      headers: is.undefined(session_cookie)
        ? undefined
        : { Cookie: session_cookie },
    },
  );
  return { response, session_cookie: cookie(response) };
}

async function data(response: Response) {
  const result = await response.json() as {
    data: { value: number | string } | null;
    scope: string;
  };
  return result;
}

async function session_count(
  tab: Awaited<ReturnType<typeof browser.open>>,
) {
  const result = await tab.json("/session-count") as { count: number };
  return result.count;
}

async function numeric_session(
  tab: Awaited<ReturnType<typeof browser.open>>,
  exponent: "18" | "20",
) {
  const seeded = await tab.fetch(`/session-seed?exponent=${exponent}`);
  const session_cookie = cookie(seeded);
  const read = await session(tab, "read", `number-${exponent}`, session_cookie);
  return data(read.response);
}

async function error_message(
  tab: Awaited<ReturnType<typeof browser.open>>,
  scope: string,
) {
  const result = await tab.json(`/error-probe?scope=${scope}`) as {
    message: string | null;
  };
  return result.message;
}

test.ended(async () => {
  await browser.close();
});

test.case("preserves real Primate request context across suspension",
  async assert => {
    await using first = await browser.open();
    await using second = await browser.open();
    const [a, b] = await Promise.all([
      first.text("/async?scope=A"),
      second.text("/async?scope=B"),
    ]);
    assert(a).equals("delayed-A");
    assert(b).equals("delayed-B");
    assert(await first.text("/async?scope=C")).equals("delayed-C");
  });

test.case("loads generated Kotlin MJS and WASM through Primate",
  async assert => {
    await using tab = await browser.open();
    assert(await tab.json("/alpha?scope=A&value=query-A"))
      .equals({
        body: "",
        path: "/alpha",
        query: "query-A",
        scope: "A",
      });
    const controls = "\b\f\u0000\u001f";
    const encoded = encodeURIComponent(controls);
    assert(await tab.json(
      `/alpha?scope=control&controls=true&value=${encoded}`,
    )).equals({
      [controls]: { value: controls },
    });
    const redirect = await tab.fetch("/beta", { redirect: "manual" });
    assert(redirect.status).equals(307);
    assert(redirect.headers.get("location")).equals("/alpha");
    const error = await tab.fetch("/beta?error=true");
    assert(error.status).equals(422);
    assert(await error.text()).includes("Kotlin error");
  });

test.case("Kotlin page selects the active route and renders props",
  async assert => {
    await using tab = await browser.open();
    const [first, other, second] = await Promise.all([
      tab.fetch("/response/page/ada"),
      tab.fetch("/response/page/other"),
      tab.fetch("/response/page/lin"),
    ]);
    assert(first.status).equals(200);
    assert(await first.text()).includes("dynamic: ada");
    assert(other.status).equals(200);
    assert(await other.text()).includes("other page");
    assert(second.status).equals(200);
    assert(await second.text()).includes("dynamic: lin");
    const created = await tab.fetch("/response/page/ada?created=1");
    assert(created.status).equals(201);
    assert(await created.text()).includes("dynamic: ada");
    await tab.goto("/response/page/ada");
    assert(tab.get('main[data-page="dynamic"]').text())
      .equals("dynamic: ada");
    await tab.click("#other-page");
    await tab.waitfor(() => tab.get('main[data-page="other"]').exists());
    assert(tab.get('main[data-page="other"]').text()).equals("other page");
    assert((await tab.fetch("/response/page/missing")).status).equals(500);
  });

test.case("uses initialized registry metadata for every method",
  async assert => {
    await using tab = await browser.open();
    const metadata = await tab.json("/methods");
    assert(metadata).equals([
      { contentType: null, method: "GET" },
      { contentType: "application/json", method: "POST" },
      { contentType: "text/plain", method: "PUT" },
      { contentType: null, method: "DELETE" },
      { contentType: null, method: "HEAD" },
      { contentType: null, method: "CONNECT" },
      { contentType: null, method: "OPTIONS" },
      { contentType: null, method: "TRACE" },
      { contentType: "text/plain", method: "PATCH" },
    ]);
    for (const [method, contentType] of [
      ["POST", "application/json"],
      ["PUT", "text/plain"],
      ["PATCH", "text/plain"],
    ]) {
      const response = await tab.fetch("/methods", {
        body: contentType === "application/json" ? "{}" : "body",
        headers: { "Content-Type": contentType },
        method,
      });
      assert(await response.text()).equals(method);
    }
    for (const method of ["DELETE", "OPTIONS"]) {
      const response = await tab.fetch("/methods", { method });
      assert(await response.text()).equals(method);
    }
    const head = await tab.fetch("/methods", { method: "HEAD" });
    assert(head.status).equals(200);
  });

test.case("maps dynamic route files to their registry scope", async assert => {
  await using tab = await browser.open();
  const response = await tab.fetch("/DYNAMIC/MiXeD?mixed=query", {
    headers: {
      Cookie: "Token=upper; token=lower",
      "X-Probe": "header",
    },
  });
  assert(await response.json()).equals({
    cookieLower: "lower",
    cookieMissing: null,
    cookieUpper: "upper",
    header: "header",
    headerMissing: null,
    id: "MiXeD",
    pathMissing: null,
    pathname: "/DYNAMIC/MiXeD",
    query: "query",
    queryMissing: null,
  });
});

test.case("initializes Kotlin once for all route modules", async assert => {
  await using tab = await browser.open();
  assert(await tab.json("/bootstrap")).equals({ count: 1 });
});

test.case("turns host and continuation failures into error responses",
  async assert => {
    await using tab = await browser.open();
    for (const path of ["/reject", "/throwing"]) {
      const response = await tab.fetch(path);
      assert(response.status).equals(500);
    }
    assert((await error_message(tab, "/reject"))
      ?.includes("session does not exist")).true();
    assert(await error_message(tab, "/throwing")).equals(
      "continuation failed",
    );
  });

test.case("stages compiler glue without generated runtime loaders",
  async assert => {
    await using tab = await browser.open();
    await tab.fetch("/bootstrap");
    const root = await fs.ref(import.meta.dirname).discover("package.json");
    const build = root.join("build");
    assert(await build.join("wasm/kotlin.wasm").exists()).true();
    const support = await build.join("kotlin").files();
    assert(support.some(file => file.name.endsWith(".import-object.mjs")))
      .true();
    assert(support.some(file => file.name.endsWith(".js-builtins.mjs")))
      .true();
    const server = await build.join("test.js").text();
    assert(server.includes("https://deno.land/std/path")).false();
    assert(server.includes("primate-kotlin-slice-fixture.mjs")).false();
  });

test.case("persists awaited sessions in and outside transactions",
  async assert => {
    await using tab = await browser.open();
    const rolled_back = await session(tab, "create-rollback", "rollback");
    assert(rolled_back.response.status).equals(200);
    assert(rolled_back.session_cookie).equals(undefined);
    const after_rollback = await session(tab, "read", "after-rollback");
    assert(after_rollback.response.status).equals(200);
    assert(await data(after_rollback.response)).equals({
      data: null,
      scope: "after-rollback",
    });

    const autocommit = await session(tab, "autocommit", "autocommit");
    assert(autocommit.session_cookie?.startsWith("session_id=")).true();
    const persisted = await session(
      tab,
      "read",
      "read-autocommit",
      autocommit.session_cookie,
    );
    assert(await data(persisted.response)).equals({
      data: { value: "autocommit" },
      scope: "read-autocommit",
    });
    await session(tab, "destroy", "cleanup", autocommit.session_cookie);
  });

test.case("round-trips finite JS numbers through Kotlin sessions",
  async assert => {
    await using first = await browser.open();
    await using second = await browser.open();
    assert(await numeric_session(first, "18")).equals({
      data: { value: 1e18 },
      scope: "number-18",
    });
    assert(await numeric_session(second, "20")).equals({
      data: { value: 1e20 },
      scope: "number-20",
    });
  });

test.case("commits, rolls back, replaces, and destroys session state",
  async assert => {
    await using tab = await browser.open();
    const created = await session(tab, "create", "created");
    const initial_cookie = created.session_cookie;
    assert(initial_cookie?.startsWith("session_id=")).true();
    assert(await data(created.response)).equals({
      data: { value: "created" },
      scope: "created",
    });

    const rolled_set = await session(
      tab,
      "set-rollback",
      "rolled-set",
      initial_cookie,
    );
    assert(rolled_set.session_cookie).equals(undefined);
    assert(await data(rolled_set.response)).equals({
      data: { value: "rolled-set" },
      scope: "rolled-set",
    });
    const after_set_rollback = await session(
      tab,
      "read",
      "after-set-rollback",
      initial_cookie,
    );
    assert(await data(after_set_rollback.response)).equals({
      data: { value: "created" },
      scope: "after-set-rollback",
    });

    const set = await session(tab, "set", "set", initial_cookie);
    assert(set.session_cookie).equals(undefined);
    const after_set = await session(tab, "read", "after-set", initial_cookie);
    assert(await data(after_set.response)).equals({
      data: { value: "set" },
      scope: "after-set",
    });

    const rolled_replace = await session(
      tab,
      "replace-rollback",
      "rolled-replace",
      initial_cookie,
    );
    assert(rolled_replace.session_cookie).equals(undefined);
    const after_replace_rollback = await session(
      tab,
      "read",
      "after-replace-rollback",
      initial_cookie,
    );
    assert(await data(after_replace_rollback.response)).equals({
      data: { value: "set" },
      scope: "after-replace-rollback",
    });

    const replaced = await session(
      tab,
      "replace",
      "replaced",
      initial_cookie,
    );
    assert(replaced.session_cookie?.startsWith("session_id=")).true();
    assert(replaced.session_cookie === initial_cookie).false();
    const replacement_cookie = replaced.session_cookie;
    const replacement = await session(
      tab,
      "read",
      "replacement",
      replacement_cookie,
    );
    assert(await data(replacement.response)).equals({
      data: { value: "replaced" },
      scope: "replacement",
    });

    const destroyed = await session(
      tab,
      "destroy",
      "destroyed",
      replacement_cookie,
    );
    assert(destroyed.session_cookie?.includes("session_id=")).true();
    assert(destroyed.response.headers.get("set-cookie")?.includes("Max-Age=0"))
      .true();
    const after_destroy = await session(
      tab,
      "read",
      "after-destroy",
      replacement_cookie,
    );
    assert(await data(after_destroy.response)).equals({
      data: null,
      scope: "after-destroy",
    });
  });

test.case("coalesces lifecycle cookies and finalizes error responses",
  async assert => {
    await using tab = await browser.open();
    const coalesced = await session(tab, "create-destroy", "coalesced");
    assert(coalesced.session_cookie).equals(undefined);

    for (const action of ["reject", "throw"]) {
      const failed = await session(tab, action, action);
      assert(failed.response.status).equals(500);
      assert(failed.session_cookie).equals(undefined);
    }
    assert((await error_message(tab, "reject"))?.includes("value")).true();
    assert(await error_message(tab, "throw")).equals(
      "session continuation failed",
    );

    for (const action of ["commit-reject", "commit-throw"]) {
      const failed = await session(tab, action, action);
      assert(failed.response.status).equals(500);
      assert(failed.session_cookie?.startsWith("session_id=")).true();
      const persisted = await session(
        tab,
        "read",
        `after-${action}`,
        failed.session_cookie,
      );
      assert(await data(persisted.response)).equals({
        data: { value: action },
        scope: `after-${action}`,
      });
      await session(tab, "destroy", "cleanup", failed.session_cookie);
    }
    assert((await error_message(tab, "commit-reject"))
      ?.includes("transaction")).true();
    assert(await error_message(tab, "commit-throw")).equals(
      "session continuation failed after commit",
    );
  });

test.case("keeps native-suspended session requests isolated",
  async assert => {
    await using tab = await browser.open();
    const baseline = await session_count(tab);
    const results = await Promise.all(["A", "B"].map(scope =>
      session(tab, "create", scope)));
    assert(await data(results[0].response)).equals({
      data: { value: "A" },
      scope: "A",
    });
    assert(await data(results[1].response)).equals({
      data: { value: "B" },
      scope: "B",
    });
    assert(results[0].session_cookie === results[1].session_cookie).false();
    await Promise.all(results.map((result, index) => session(
      tab,
      "destroy",
      `cleanup-${index}`,
      result.session_cookie,
    )));

    const independent = await session(tab, "create", "C");
    assert(await data(independent.response)).equals({
      data: { value: "C" },
      scope: "C",
    });
    assert(independent.session_cookie === results[0].session_cookie).false();
    assert(independent.session_cookie === results[1].session_cookie).false();
    await session(tab, "destroy", "cleanup-C", independent.session_cookie);
    assert(await session_count(tab)).equals(baseline);
  });

test.case("serializes concurrent creates on one session handle",
  async assert => {
    await using tab = await browser.open();
    const baseline = await session_count(tab);
    const created = await session(tab, "concurrent-create", "overlap");
    assert(created.response.status).equals(200);
    assert(created.session_cookie?.startsWith("session_id=")).true();
    assert(await created.response.text()).equals("concurrent-overlap");
    assert(await session_count(tab)).equals(baseline + 1);
    const persisted = await session(
      tab,
      "read",
      "after-overlap",
      created.session_cookie,
    );
    assert(await data(persisted.response)).equals({
      data: { value: "overlap-first" },
      scope: "after-overlap",
    });
    await session(tab, "destroy", "cleanup", created.session_cookie);
    assert(await session_count(tab)).equals(baseline);
  });
