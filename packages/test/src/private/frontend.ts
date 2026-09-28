import head from "#frontend/head";
import imports from "#frontend/imports";
import style from "#frontend/style";
import setup from "#setup";
import env from "@rcompat/env";
import test from "@rcompat/test";

const ssr = env.try("SSR") !== "0";
const csr = env.try("CSR") !== "0";

function frontend(dirname: string) {
  const browser = setup(dirname);

  test.ended(async () => {
    await browser.close();
  });

  test.case("pure ssr does not emit hydration payload", async assert => {
    if (!(ssr && !csr)) return;

    await using tab = await browser.open();

    const html = await tab.text("/submit");
    assert(html.includes('id="hydration"')).false();
    assert(html.includes('type="module"')).false();

    await tab.goto("/submit");
    assert(tab.get("#hydration").exists()).false();
  });

  test.case("renders h1", async assert => {
    await using tab = await browser.open();
    await tab.goto("/");
    assert(tab.get("h1").text()).equals("Hello");
  });

  test.case("renders props", async assert => {
    await using tab = await browser.open();
    await tab.goto("/props");
    assert(tab.get("span").text()).equals("bar");
  });

  test.case("missing props are empty", async assert => {
    await using tab = await browser.open();
    await tab.goto("/no-props");
    assert(tab.get("#request").text()).equals("");
  });

  test.case("renders request prop", async assert => {
    await using tab = await browser.open();
    await tab.goto("/request-prop");
    assert(tab.get("#request").text()).equals("foo");
  });

  test.case("submitted flips to true after 204", async assert => {
    await using tab = await browser.open();
    await tab.goto("/submit");
    await tab.click("button");
    assert(tab.get("#submitted").exists()).equals(csr);
  });

  test.case("redirect navigates to new page", async assert => {
    await using tab = await browser.open();
    await tab.goto("/redirect");
    await tab.click("button");
    csr && await tab.waitfor(() => tab.get("h1").text() === "Redirected");
    assert(tab.get("h1").text()).equals("Redirected");
  });

  test.case("back after redirected submit restores previous page", async assert => {
    await using tab = await browser.open();
    await tab.goto("/redirect");
    await tab.click("button");
    csr && await tab.waitfor(() => tab.get("h1").text() === "Redirected");
    await tab.back();
    csr && await tab.waitfor(() => tab.pathname() === "/redirect");
    csr && await tab.waitfor(() => tab.get("form").exists());
    assert(tab.pathname()).equals("/redirect");
    assert(tab.get("form").exists()).true();
    assert(tab.get("h1").exists()).false();
  });

  test.case("forward after back restores redirected page", async assert => {
    await using tab = await browser.open();
    await tab.goto("/redirect");
    await tab.click("button");
    csr && await tab.waitfor(() =>
      tab.pathname() === "/redirected" && tab.get("h1").text() === "Redirected",
    );
    await tab.back();
    csr && await tab.waitfor(() =>
      tab.pathname() === "/redirect" && tab.get("form").exists(),
    );
    await tab.forward();
    csr && await tab.waitfor(() =>
      tab.pathname() === "/redirected" && tab.get("h1").text() === "Redirected",
    );
    assert(tab.pathname()).equals("/redirected");
    assert(tab.get("h1").text()).equals("Redirected");
  });

  test.case("pathname prop reflects current page after navigation", async assert => {
    await using tab = await browser.open();
    await tab.goto("/");
    await tab.click("#pathname");
    assert(tab.get("#pathname").text()).equals("/pathname");
  });

  test.case("app:request is reactive", async assert => {
    await using tab = await browser.open();
    await tab.goto("/pathname");
    assert(tab.get("#pathname").text()).equals("/pathname");
    await tab.click("#next");
    assert(tab.get("#pathname").text()).equals("/pathnamed");
    await tab.click("#previous");
    assert(tab.get("#pathname").text()).equals("/pathname");
  });

  test.case("public client navigates", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname");
    await tab.click("#public-navigate");
    await tab.waitfor(() => tab.pathname() === "/pathnamed");
    assert(tab.window.location.search).equals("?from=navigate");
  });

  test.case("public client navigates shallowly", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname");
    await tab.click("#shallow-navigate");
    await tab.waitfor(() => tab.window.location.search === "?filter=a");
    if (!dirname.includes("/marko/")) {
      await tab.waitfor(() => tab.get("#query").text() === "a");
    }
    assert(tab.pathname()).equals("/pathname");
    assert(tab.window.location.search).equals("?filter=a");
  });

  const cases = {
    json: JSON.stringify({ foo: "bar" }),
    text: "hello",
    form: JSON.stringify({ foo: "bar" }),
    multipart: JSON.stringify({ foo: "bar", file: "hello" }),
    blob: "hello",
    schema: JSON.stringify({ foo: "bar" }),
  };

  if (csr) {
    test.case("route client call returns typed response", async assert => {
      await using tab = await browser.open();
      for (const [name, returns] of Object.entries(cases)) {
        await tab.goto(`/route-client/${name}`);
        await tab.click("button");
        await tab.waitfor(() => tab.get("#result").exists());
        assert(tab.get("#result").text()).equals(returns);
      }
    });

    test.case("route client schema rejects invalid body", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/schema");
      await tab.click("#send-invalid");
      await tab.waitfor(() => tab.get("#error").exists());
      assert(tab.get("#error").text()).equals("400");
    });
  }

  test.case("route client call works at top level", async assert => {
    await using tab = await browser.open();
    for (const [name, returns] of Object.entries(cases)) {
      await tab.goto(`/route-client/${name}?top-level`);
      assert(tab.get("#result").text()).equals(returns);
    }
  });

  test.case("response.page renders collocated route page", async assert => {
    const frontend_name = dirname.split("/").at(-2);
    await using tab = await browser.open();
    await tab.goto("/route-client/props-type");
    csr && await tab.waitfor(() => tab.get("#result").exists());
    assert(tab.get("#result").text()).equals(frontend_name);
  });

  test.case("response.page renders collocated layout page", async assert => {
    const frontend_name = dirname.split("/").at(-2);
    await using tab = await browser.open();
    await tab.goto("/route-client/page-layout");
    csr && await tab.waitfor(() => tab.get("#result").exists());
    assert(tab.get("#layout-page").text()).equals(frontend_name);
    assert(tab.get("#result").text()).equals(frontend_name);
  });

  if (csr) {
    test.case("route client action form succeeds", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/action");
      await tab.set("#foo", "hello");
      await tab.click("#send");
      await tab.waitfor(() => tab.get("#result").exists());
      assert(tab.get("#result").json()).equals({ foo: "hello" });
    });

    test.case("route client action form shows field error", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/action");
      await tab.set("#foo", "bar");
      await tab.click("#send");
      await tab.waitfor(() => tab.get("#error").exists());
      assert(tab.get("#error").text()).equals("min 5 characters");
    });

    test.case("url-bound form succeeds", async assert => {
      await using tab = await browser.open();
      await tab.goto("/form");
      assert(tab.get("#submitted").exists()).false();
      await tab.click("button");
      await tab.waitfor(() => tab.get("#submitted").exists());
      assert(tab.get("#submitted").exists()).true();
    });

    test.case("form controls do not shadow the action URL", async assert => {
      await using tab = await browser.open();
      await tab.goto("/form");

      const control = tab.window.document.createElement("input");
      control.name = "action";
      control.type = "hidden";
      control.value = "queue";
      tab.window.document.querySelector("form")?.append(control);

      await tab.click("button");
      await tab.waitfor(() => tab.get("#submitted").exists());
      assert(tab.get("#submitted").exists()).true();
    });

    test.case("url-bound form shows field error", async assert => {
      await using tab = await browser.open();
      await tab.goto("/form");
      await tab.set("input[type=number]", "21");
      await tab.click("button");
      await tab.waitfor(() => tab.get("#counter-error").exists());
      assert(tab.get("#counter-error").text()).equals("21 is out of range");
    });

    test.case("field increments and shows error at limit", async assert => {
      await using tab = await browser.open();
      await tab.goto("/counter");
      for (let i = 0; i < 10; i++) {
        const expected = String(11 + i);
        await tab.click("button:last-of-type");
        await tab.waitfor(() => tab.get("span").text() === expected);
      }
      assert(tab.get("span").text()).equals("20");
      assert(tab.get("p").exists()).false();
      await tab.click("button:last-of-type");
      await tab.waitfor(() => tab.get("p").exists());
      assert(tab.get("p").exists()).true();
    });

    test.case("action form shows form-level error", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/form-level");
      await tab.set("#foo", "invalid");
      await tab.click("#send");
      await tab.waitfor(() => tab.get("#error").exists());
      assert(tab.get("#error").exists()).true();
    });

    test.case("action form succeeds with valid value", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/form-level");
      await tab.set("#foo", "valid");
      await tab.click("#send");
      await tab.waitfor(() => tab.get("#result").exists());
      assert(tab.get("#result").text()).equals("ok");
    });
  }

  test.case("navigation preserves query string", async assert => {
    await using tab = await browser.open();
    await tab.goto("/link-with-query");
    await tab.click("#link");
    assert(tab.window.location.search).equals("?foo=bar");
  });

  if (csr) {
    test.case("route client path param is interpolated", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/path/foo");
      await tab.click("button");
      await tab.waitfor(() => tab.get("#result").exists());
      assert(tab.get("#result").json()).equals({ name: "foo" });
    });

    test.case("same-route navigation remounts the page", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/path/foo");
      assert(tab.get("#local-name").text()).equals("foo");
      await tab.click("#same-route");
      await tab.waitfor(() =>
        tab.pathname() === "/route-client/path/bar"
        && tab.get("#local-name").text() === "bar"
      );
      assert(tab.get("#local-name").text()).equals("bar");
    });

    test.case("route client optional path param is interpolated", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/optional-path/foo");
      await tab.click("button");
      await tab.waitfor(() => tab.get("#result").exists());
      assert(tab.get("#result").json()).equals({ name: "foo" });
    });

    test.case("route client rest path param is interpolated", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/rest-path/foo/bar");
      await tab.click("button");
      await tab.waitfor(() => tab.get("#result").exists());
      assert(tab.get("#result").json()).equals({ name: "foo/bar" });
    });

    test.case("route client optional rest path param is interpolated", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/optional-rest-path/foo/bar");
      await tab.click("button");
      await tab.waitfor(() => tab.get("#result").exists());
      assert(tab.get("#result").json()).equals({ name: "foo/bar" });
    });

    test.case("route client form with path param submits correctly", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/path-action/hello");
      await tab.set("#foo", "world");
      await tab.click("#send");
      await tab.waitfor(() => tab.get("#result").exists());
      assert(tab.get("#result").json()).equals({ name: "hello", foo: "world" });
    });

    test.case("route client action form redirect navigates to new page", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/action-redirect");
      await tab.click("#send");
      await tab.waitfor(() =>
        tab.pathname() === "/redirected" && tab.get("h1").text() === "Redirected",
      );
      assert(tab.pathname()).equals("/redirected");
      assert(tab.get("h1").text()).equals("Redirected");
    });
  }

  test.group("i18n", () => {
    test.case("renders default locale", async assert => {
      await using tab = await browser.open();
      await tab.goto("/i18n");
      assert(tab.get("#locale").text()).equals("en-US");
      assert(tab.get("#title").text()).equals("Title");
    });

    if (!csr) {
      test.case("renders german from Accept-Language header", async assert => {
        await using tab = await browser.open();
        const html = await tab.text("/i18n", {
          headers: { "Accept-Language": "de-DE" },
        });
        assert(html.includes("de-DE")).true();
        assert(html.includes("en-US")).false();
      });
    }

    if (csr) {
      test.case("switches locale on button click", async assert => {
        await using tab = await browser.open();
        await tab.goto("/i18n");
        assert(tab.get("#title").text()).equals("Title");
        await tab.click("#de");
        await tab.waitfor(() => tab.get("#title").text() === "Titel");
        assert(tab.get("#title").text()).equals("Titel");
        await tab.click("#en");
        await tab.waitfor(() => tab.get("#title").text() === "Title");
        assert(tab.get("#title").text()).equals("Title");
      });

      test.case("persists locale after reload", async assert => {
        await using tab = await browser.open();
        await tab.goto("/i18n");
        await tab.click("#de");
        await tab.waitfor(() => tab.get("#title").text() === "Titel");
        await tab.goto("/i18n");
        assert(tab.get("#title").text()).equals("Titel");
      });

      test.case("persists locale during client navigation", async assert => {
        await using tab = await browser.open();
        await tab.goto("/i18n");
        await tab.click("#de");
        await tab.waitfor(() => tab.get("#title").text() === "Titel");
        await tab.goto("/");
        await tab.goto("/i18n");
        await tab.waitfor(() => tab.get("#title").text() === "Titel");
        assert(tab.get("#title").text()).equals("Titel");
      });

      test.case("propagates locale to layout", async assert => {
        await using tab = await browser.open();
        await tab.goto("/i18n");
        await tab.click("#de");
        await tab.waitfor(() => tab.get("#layout-locale").text() === "de-DE");
        assert(tab.get("#layout-locale").text()).equals("de-DE");
      });
    }
  });

  return browser;
}

frontend.head = head;
frontend.imports = imports;
frontend.style = style;

export default frontend;
