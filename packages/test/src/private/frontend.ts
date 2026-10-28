import head from "#frontend/head";
import imports from "#frontend/imports";
import style from "#frontend/style";
import setup from "#setup";
import env from "@rcompat/env";
import test from "@rcompat/test";
import is from "@rcompat/is";

const ssr = env.try("SSR") !== "0";
const csr = env.try("CSR") !== "0";

type NavigationDetail = { source: string; url: string };

function navigation_detail(event: unknown): NavigationDetail {
  if (!is.object(event) || !("detail" in event)) {
    throw new Error("Invalid navigation completion event");
  }
  const { detail } = event;
  if (!is.object(detail)
    || !("source" in detail) || !is.string(detail.source)
    || !("url" in detail) || !is.string(detail.url)) {
    throw new Error("Invalid navigation completion detail");
  }
  return { source: detail.source, url: detail.url };
}

function frontend(dirname: string) {
  const browser = setup(dirname);
  type Tab = Awaited<ReturnType<typeof browser.open>>;
  type Stylesheet = {
    dispatchEvent: (event: unknown) => unknown;
    href: string;
    media: string;
    tagName: string;
  };

  const intercept_stylesheets = (
    tab: Tab,
    intercept: (link: Stylesheet) => boolean,
  ) => {
    const document_head = tab.window.document.head;
    const append = document_head.append.bind(document_head);
    document_head.append = ((...nodes: Parameters<typeof append>) => {
      append(...nodes.filter(node => {
        const link = node as unknown as Stylesheet;
        return link.tagName !== "LINK" || link.media !== "not all"
          || !intercept(link);
      }));
    }) as typeof append;
  };

  const fail_stylesheet = (tab: Tab, link: Stylesheet) => {
    Promise.resolve().then(() => {
      link.dispatchEvent(new tab.window.Event("error"));
    });
  };

  test.ended(async () => {
    await browser.close();
  });

  test.case("pure ssr does not emit hydration payload", async assert => {
    if (!(ssr && !csr)) return;

    await using tab = await browser.open();

    const html = await tab.text("/submit");
    assert(html.includes('id="hydration"')).false();
    assert(html.includes('type="module"')).false();
    assert(html.includes('rel="modulepreload"')).false();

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

  test.case("client bundle output graphs are isolated", async assert => {
    const files = await browser.client_files();
    const protected_files = files.filter(file =>
      file.path.startsWith("/bundle-protected/app/"));
    const public_files = files.filter(file =>
      !file.path.startsWith("/bundle-protected/app/")
      && file.path !== "/server-stamp.js");

    assert(protected_files.some(file =>
      file.text.includes("PROTECTED_ONLY_JS_MARKER"))).true();
    assert(protected_files.some(file =>
      file.text.includes("protected-bundle-marker"))).true();
    assert(public_files.some(file =>
      file.text.includes("PUBLIC_ONLY_JS_MARKER"))).true();
    assert(public_files.some(file =>
      file.text.includes("public-bundle-marker"))).true();
    assert(public_files.some(file =>
      file.text.includes("PROTECTED_ONLY_JS_MARKER")
      || file.text.includes("protected-bundle-marker")
      || file.text.includes("/bundle-protected/app/"))).false();
    assert(files.some(file => file.path.endsWith(".map"))).false();
    if (dirname.includes("/react/")) {
      assert(protected_files.some(file =>
        file.text.includes("PROTECTED_LAZY_JS_MARKER"))).true();
      assert(protected_files.some(file => file.path.endsWith(".txt"))).true();
      if (csr) {
        assert(protected_files.some(file =>
          file.text.includes("SHARED_ENTRY_MARKER"))).true();
        assert(public_files.some(file =>
          file.text.includes("SHARED_ENTRY_MARKER"))).true();
      }
      assert(public_files.some(file =>
        file.text.includes("PROTECTED_LAZY_JS_MARKER")
        || file.text.includes("PROTECTED_FILE_ASSET_MARKER"))).false();
      assert(files.some(file =>
        file.text.includes("SERVER_ONLY_ROUTE_MARKER"))).false();
    }
  });

  test.case("client payloads exclude request credentials", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    const session = "00000000-0000-4000-8000-000000000001";
    const secrets = [
      session,
      "authorization-secret",
      "cookie-secret",
      "proxy-secret",
    ];
    const headers = {
      Authorization: "Bearer authorization-secret",
      Cookie: `session_id=${session}; private=cookie-secret`,
      "X-Proxy-Token": "proxy-secret",
    };

    const html = await tab.text("/", { headers });
    for (const secret of secrets) assert(html.includes(secret)).false();

    const response = await tab.fetch("/", {
      headers: {
        ...headers,
        Accept: "application/json",
        "Primate-Navigation": "true",
      },
    });
    const data = await response.json() as any;
    const serialized = JSON.stringify(data);

    assert(response.ok).true();
    assert("headers" in data.request).false();
    assert("cookies" in data.request).false();
    assert("context" in data.request).false();
    assert(data.modules.i18n.locale).equals("en-US");
    for (const secret of secrets) assert(serialized.includes(secret)).false();
  });

  test.case("virtual route groups create shared-graph chunks", async assert => {
    const files = await browser.client_files();
    const app_files = files.filter(file => file.path.startsWith("/app-"));
    const group_files = files.filter(file => file.path.startsWith("/group-"));

    assert(group_files.some(file =>
      file.text.includes("VIRTUAL_GROUP_CHUNK_MARKER"))).true();
    assert(app_files.some(file =>
      file.text.includes("VIRTUAL_GROUP_CHUNK_MARKER"))).false();
    assert(group_files.every(file =>
      !file.path.startsWith("/bundle-protected/"))).true();
  });

  test.case("initial HTML preloads only static app chunks", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    const html = await tab.text("/");
    const tags = html.matchAll(/<link [^>]*rel="modulepreload"[^>]*\/>/gu);
    const preloads = [...tags]
      .map(match => match[0]);

    assert(preloads.length > 0).true();
    assert(preloads.every(preload =>
      preload.includes('href="/chunk-'))).true();
    assert(preloads.some(preload => preload.includes("/group-"))).false();

    if (dirname.includes("/react/")) {
      const protected_html = await tab.text("/bundle-protected");
      const protected_tags = protected_html.matchAll(
        /<link [^>]*rel="modulepreload"[^>]*\/>/gu,
      );
      const protected_preloads = [...protected_tags].map(match => match[0]);
      assert(protected_preloads.some(preload =>
        preload.includes("protected-lazy"))).false();
    }
  });

  test.case("inactive virtual group CSS remains lazy", async assert => {
    if (!csr || !dirname.includes("/react/")) return;
    await using tab = await browser.open();
    const initial = await tab.text("/");
    const grouped = await tab.text("/grouped");

    assert(/href="\/group-[^"]+\.css"/u.test(initial)).false();
    assert(/href="\/group-[^"]+\.css"/u.test(grouped)).true();
  });

  test.case("virtual route groups preserve URLs and scoped layouts", async assert => {
    if (!dirname.includes("/react/")) return;
    await using tab = await browser.open();
    await tab.goto("/grouped");
    assert(tab.pathname()).equals("/grouped");
    assert(tab.get("#virtual-group-layout").text()).equals("account");
    assert(tab.get("#virtual-group-page").text())
      .equals("VIRTUAL_GROUP_CHUNK_MARKERnext");
    assert(["#070809", "rgb(7, 8, 9)"].includes(
      tab.window.getComputedStyle(tab.get("#virtual-group-page").get()).color,
    )).true();
  });

  test.case("client navigation traverses virtual group seams", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    await tab.goto("/");
    const document = tab.window.document;
    const append = document.head.append.bind(document.head);
    let group_scripts = 0;
    document.head.append = ((...nodes: Parameters<typeof append>) => {
      group_scripts += nodes.filter(node => {
        const script = node as unknown as { src?: string; tagName?: string };
        return script.tagName === "SCRIPT" && script.src?.includes("/group-");
      }).length;
      append(...nodes);
    }) as typeof append;

    await tab.click("#virtual-group");
    await tab.waitfor(() => tab.get("#virtual-group-page").exists(), 5000);
    assert(tab.window.document === document).true();
    assert(tab.pathname()).equals("/grouped");
    assert(group_scripts).equals(1);

    await tab.click("#virtual-group-next");
    await tab.waitfor(() => tab.get("#virtual-group-next-page").exists());
    assert(tab.window.document === document).true();
    assert(tab.pathname()).equals("/grouped-next");
    assert(group_scripts).equals(1);
  });

  test.case("failed virtual group chunks preserve the active app", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    await tab.goto("/");
    const document = tab.window.document;
    const append = document.head.append.bind(document.head);
    document.head.append = ((...nodes: Parameters<typeof append>) => {
      for (const node of nodes) {
        const script = node as unknown as {
          dispatchEvent: (event: unknown) => unknown;
          src: string;
          tagName: string;
        };
        if (script.tagName === "SCRIPT" && script.src.includes("/group-")) {
          Promise.resolve().then(() => script.dispatchEvent(
            new tab.window.Event("error"),
          ));
        } else {
          append(node);
        }
      }
    }) as typeof append;

    await tab.click("#virtual-group");
    await new Promise(resolve => setTimeout(resolve, 20));
    assert(tab.window.document === document).true();
    assert(tab.pathname()).equals("/");
    assert(tab.get("h1").text()).equals("Hello");
  });

  test.case("direct entries select their client bundle", async assert => {
    await using tab = await browser.open();
    const public_html = await tab.text("/bundle-public");
    const protected_html = await tab.text("/bundle-protected");

    assert(public_html.includes("/bundle-protected/app/")).false();
    assert(protected_html.includes("/bundle-protected/app/app-")).true();
    if (dirname.includes("/react/") && csr) {
      assert(public_html.includes('src="/shared-')).true();
      assert(protected_html.includes(
        'src="/bundle-protected/app/shared-',
      )).true();
    }

    await tab.goto("/bundle-protected");
    csr && await tab.waitfor(() => tab.get("#bundle-marker").exists(), 5000);
    assert(tab.get("#bundle-marker").text()).equals("PROTECTED_ONLY_JS_MARKER");
    const color = tab.window.getComputedStyle(tab.get("#bundle-page").get()).color;
    assert(["#040506", "rgb(4, 5, 6)"].includes(color)).true();
    if (dirname.includes("/react/")) {
      const files = await browser.client_files();
      const asset = files.find(file => file.path.endsWith(".txt"))!;
      assert(asset.path.startsWith("/bundle-protected/app/")).true();
      assert(await tab.text(asset.path)).equals("PROTECTED_FILE_ASSET_MARKER\n");
    }
  });

  test.case("client bundle boundaries switch apps in place", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    await tab.goto("/bundle-public");
    const public_document = tab.window.document;

    await tab.click("#bundle-within");
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PUBLIC_WITHIN_GROUP");
    assert(tab.window.document === public_document).true();

    await tab.click("#bundle-back");
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PUBLIC_ONLY_JS_MARKER");
    await tab.click("#bundle-cross");
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PROTECTED_ONLY_JS_MARKER",
    5000);
    assert(tab.window.document === public_document).true();
    const color = tab.window.getComputedStyle(tab.get("#bundle-page").get()).color;
    assert(["#040506", "rgb(4, 5, 6)"].includes(color)).true();

    await tab.click("#bundle-cross");
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PUBLIC_ONLY_JS_MARKER");
    assert(tab.window.document === public_document).true();
    const public_color = tab.window
      .getComputedStyle(tab.get("#bundle-page").get()).color;
    assert(["#010203", "rgb(1, 2, 3)"].includes(public_color)).true();

    for (let repeat = 0; repeat < 2; repeat++) {
      await tab.click("#bundle-cross");
      await tab.waitfor(() =>
        tab.get("#bundle-marker").text() === "PROTECTED_ONLY_JS_MARKER");
      await tab.click("#bundle-cross");
      await tab.waitfor(() =>
        tab.get("#bundle-marker").text() === "PUBLIC_ONLY_JS_MARKER");
    }
    assert(tab.window.document === public_document).true();
  });

  test.case("partition app and styles avoid fetch preflights", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    await tab.goto("/bundle-public");
    const fetch = tab.window.fetch.bind(tab.window);
    let preflights = 0;
    tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
      const url = new URL(String(args[0]), tab.window.location.href);
      const file = url.pathname.split("/").at(-1) ?? "";
      if (url.pathname.includes("/bundle-protected/app/")
        && (file.startsWith("app-") || file.endsWith(".css"))) {
        preflights++;
      }
      return fetch(...args);
    }) as typeof fetch;
    await tab.click("#bundle-cross");
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PROTECTED_ONLY_JS_MARKER");
    assert(preflights).equals(0);
  });

  test.case("client bundle history switches partitions", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    await tab.goto("/bundle-public");
    await tab.click("#bundle-cross");
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PROTECTED_ONLY_JS_MARKER");

    await tab.back();
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PUBLIC_ONLY_JS_MARKER");
    const color = tab.window.getComputedStyle(tab.get("#bundle-page").get()).color;
    assert(["#010203", "rgb(1, 2, 3)"].includes(color)).true();
    await tab.forward();
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PROTECTED_ONLY_JS_MARKER");
  });

  test.case("form redirects switch client partitions", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    await tab.goto("/bundle-public");
    const document = tab.window.document;
    let detail: { dom: string; source: string; url: string } | undefined;
    tab.window.addEventListener("primate:navigation-end", event => {
      const dom = tab.get("#bundle-marker").text();
      if (is.undefined(dom)) throw new Error("Bundle marker missing");
      detail = {
        ...navigation_detail(event),
        dom,
      };
    });
    const form = document.createElement("form");
    form.action = "/bundle-public/switch";
    form.method = "post";
    document.body.append(form);
    form.dispatchEvent(new tab.window.Event("submit", {
      bubbles: true,
      cancelable: true,
    }));
    await tab.waitfor(() =>
      tab.get("#bundle-marker").text() === "PROTECTED_ONLY_JS_MARKER");
    assert(tab.window.document === document).true();
    assert(tab.pathname()).equals("/bundle-protected");
    assert(detail?.source).equals("form");
    assert(detail?.url).equals(tab.window.location.href);
    assert(detail?.dom).equals("PROTECTED_ONLY_JS_MARKER");
  });

  test.case("failed partition assets preserve the active app", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    await tab.goto("/bundle-public");
    const document = tab.window.document;
    let protected_requests = 0;
    let completions = 0;
    tab.window.addEventListener("primate:navigation-end", () => completions++);
    intercept_stylesheets(tab, link => {
      if (link.href.includes("/bundle-protected/app/")) {
        protected_requests++;
        fail_stylesheet(tab, link);
        return true;
      }
      return false;
    });

    assert(protected_requests).equals(0);
    await tab.click("#bundle-cross");
    assert(protected_requests > 0).true();
    assert(tab.window.document === document).true();
    assert(tab.pathname()).equals("/bundle-public");
    assert(tab.get("#bundle-marker").text()).equals("PUBLIC_ONLY_JS_MARKER");
    assert(completions).equals(0);
    const color = tab.window.getComputedStyle(tab.get("#bundle-page").get()).color;
    assert(["#010203", "rgb(1, 2, 3)"].includes(color)).true();
  });

  test.case("failed partition assets roll history back", async assert => {
    if (!csr) return;

    await using back = await browser.open();
    await back.goto("/bundle-public");
    await back.click("#bundle-cross");
    await back.waitfor(() => back.pathname() === "/bundle-protected");
    let deny_public = true;
    intercept_stylesheets(back, link => {
      if (deny_public && !link.href.includes("/bundle-protected/app/")) {
        fail_stylesheet(back, link);
        return true;
      }
      return false;
    });
    await back.back();
    await back.waitfor(() => back.pathname() === "/bundle-protected");
    assert(back.get("#bundle-marker").text()).equals(
      "PROTECTED_ONLY_JS_MARKER",
    );
    deny_public = false;
    await back.back();
    await back.waitfor(() => back.pathname() === "/bundle-public");

    await using forward = await browser.open();
    await forward.goto("/bundle-public");
    await forward.click("#bundle-cross");
    await forward.waitfor(() => forward.pathname() === "/bundle-protected");
    await forward.back();
    await forward.waitfor(() => forward.pathname() === "/bundle-public");
    let deny_protected = true;
    intercept_stylesheets(forward, link => {
      if (deny_protected
        && link.href.includes("/bundle-protected/app/")) {
        fail_stylesheet(forward, link);
        return true;
      }
      return false;
    });
    await forward.forward();
    await forward.waitfor(() => forward.pathname() === "/bundle-public");
    assert(forward.get("#bundle-marker").text()).equals(
      "PUBLIC_ONLY_JS_MARKER",
    );
    deny_protected = false;
    await forward.forward();
    await forward.waitfor(() => forward.pathname() === "/bundle-protected");
  });

  test.case("denied pages roll history back", async assert => {
    if (!csr) return;
    const denied = (tab: Awaited<ReturnType<typeof browser.open>>) => {
      const fetch = tab.window.fetch.bind(tab.window);
      let pathname = "";
      tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
        if (new URL(String(args[0]), tab.window.location.href).pathname === pathname) {
          return Promise.resolve(new tab.window.Response(null, {
            headers: { "Content-Type": "application/json" },
            status: 401,
          }));
        }
        return fetch(...args);
      }) as typeof fetch;
      return (value: string) => {
        pathname = value;
      };
    };

    await using back = await browser.open();
    await back.goto("/bundle-public");
    await back.click("#bundle-cross");
    await back.waitfor(() => back.pathname() === "/bundle-protected");
    const deny_back = denied(back);
    deny_back("/bundle-public");
    await back.back();
    await back.waitfor(() => back.pathname() === "/bundle-protected");
    assert(back.get("#bundle-marker").text()).equals(
      "PROTECTED_ONLY_JS_MARKER",
    );
    deny_back("");
    await back.back();
    await back.waitfor(() => back.pathname() === "/bundle-public");

    await using forward = await browser.open();
    await forward.goto("/bundle-public");
    await forward.click("#bundle-cross");
    await forward.waitfor(() => forward.pathname() === "/bundle-protected");
    await forward.back();
    await forward.waitfor(() => forward.pathname() === "/bundle-public");
    const deny_forward = denied(forward);
    deny_forward("/bundle-protected");
    await forward.forward();
    await forward.waitfor(() => forward.pathname() === "/bundle-public");
    assert(forward.get("#bundle-marker").text()).equals(
      "PUBLIC_ONLY_JS_MARKER",
    );
    deny_forward("");
    await forward.forward();
    await forward.waitfor(() => forward.pathname() === "/bundle-protected");
  });

  for (const direction of ["back", "forward"] as const) {
    test.case(`failed ${direction} refreshes the restored route`,
      async assert => {
        if (!csr) return;

        const eventually = async (condition: () => boolean) => {
          const start = Date.now();
          while (Date.now() - start < 5000) {
            if (condition()) return;
            await new Promise(resolve => setTimeout(resolve, 10));
          }
          throw new Error("Timed out waiting for history restoration");
        };

        await using tab = await browser.open();
        await tab.goto("/pathname");
        const { document, location } = tab.window;
        const link = document.createElement("a");
        link.href = "/pathname?filter=next";
        document.body.append(link);
        link.click();
        await tab.waitfor(() => location.search === "?filter=next");
        if (direction === "forward") {
          await tab.back();
          await tab.waitfor(() => location.search === "");
        }

        const target = direction === "back" ? "" : "?filter=next";
        const restored = direction === "back" ? "?filter=next" : "";
        const fetch = tab.window.fetch.bind(tab.window);
        const refreshes: string[] = [];
        let release_history: (() => void) | undefined;
        let release_wrong: (() => void) | undefined;
        delete document.documentElement.dataset.refresh;
        tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
          const url = new URL(String(args[0]), location.href);
          if (url.pathname !== "/pathname") return fetch(...args);
          if (url.search === target && !is.defined(release_history)) {
            return new Promise(resolve => {
              release_history = () => resolve(new tab.window.Response("failed", {
                headers: { "Content-Type": "application/json" },
                status: 500,
              }));
            });
          }
          refreshes.push(url.pathname + url.search);
          if (url.search === target) {
            return new Promise(resolve => {
              release_wrong = () => resolve(fetch(args[0], {
                ...args[1], signal: undefined,
              }));
            });
          }
          return fetch(...args);
        }) as typeof fetch;

        const moving = direction === "back" ? tab.back() : tab.forward();
        await eventually(() => is.defined(release_history));
        await tab.click("#public-refresh");
        release_history?.();
        await eventually(() => location.search === restored);
        release_wrong?.();
        await moving;
        await eventually(() =>
          document.documentElement.dataset.refresh === "true");

        assert(tab.pathname()).equals("/pathname");
        assert(location.search).equals(restored);
        assert(tab.get("#query").text()).equals(
          direction === "back" ? "next" : "",
        );
        assert(refreshes).equals([`/pathname${restored}`]);
      });
  }

  test.case("superseded history failures do not roll back", async assert => {
    if (!csr) return;
    const eventually = async (condition: () => boolean) => {
      const start = Date.now();
      while (Date.now() - start < 5000) {
        if (condition()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      throw new Error("Timed out waiting for interleaved navigation");
    };

    await using back = await browser.open();
    await back.goto("/bundle-public");
    await back.click("#bundle-cross");
    await back.waitfor(() => back.pathname() === "/bundle-protected");
    let completions = 0;
    back.window.addEventListener(
      "primate:navigation-end",
      () => completions++,
    );
    let back_requested = false;
    let release_back!: () => void;
    intercept_stylesheets(back, link => {
      if (!back_requested
        && !link.href.includes("/bundle-protected/app/")) {
        back_requested = true;
        release_back = () => fail_stylesheet(back, link);
        return true;
      }
      return false;
    });
    const stale_back = back.back();
    await eventually(() => back_requested);
    back.get("#bundle-cross").get().setAttribute(
      "href",
      "/bundle-public/next",
    );
    back.get("#bundle-cross").get().dispatchEvent(new back.window.MouseEvent(
      "click",
      { bubbles: true, cancelable: true },
    ));
    await eventually(() =>
      back.get("#bundle-marker").text() === "PUBLIC_WITHIN_GROUP");
    release_back();
    await stale_back;
    assert(back.pathname()).equals("/bundle-public/next");
    assert(completions).equals(1);
    await back.back();
    await back.waitfor(() => back.pathname() === "/bundle-public");
    assert(back.get("#bundle-marker").text()).equals("PUBLIC_ONLY_JS_MARKER");

    await using forward = await browser.open();
    await forward.goto("/bundle-public");
    await forward.click("#bundle-cross");
    await forward.waitfor(() => forward.pathname() === "/bundle-protected");
    await forward.back();
    await forward.waitfor(() => forward.pathname() === "/bundle-public");
    let forward_requested = false;
    let release_forward!: () => void;
    intercept_stylesheets(forward, link => {
      if (!forward_requested
        && link.href.includes("/bundle-protected/app/")) {
        forward_requested = true;
        release_forward = () => fail_stylesheet(forward, link);
        return true;
      }
      return false;
    });
    const stale_forward = forward.forward();
    await eventually(() => forward_requested);
    forward.get("#bundle-cross").get().setAttribute(
      "href",
      "/bundle-public/next",
    );
    forward.get("#bundle-cross").get().dispatchEvent(
      new forward.window.MouseEvent(
        "click",
        { bubbles: true, cancelable: true },
      ),
    );
    await eventually(() =>
      forward.get("#bundle-marker").text() === "PUBLIC_WITHIN_GROUP");
    release_forward();
    await stale_forward;
    assert(forward.pathname()).equals("/bundle-public/next");
    await forward.back();
    await forward.waitfor(() => forward.pathname() === "/bundle-protected");
    assert(forward.get("#bundle-marker").text()).equals(
      "PROTECTED_ONLY_JS_MARKER",
    );
  });

  test.case("non-app form redirects preserve history", async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    await tab.goto("/bundle-public");
    const document = tab.window.document;
    const length = tab.window.history.length;
    const fetch = tab.window.fetch.bind(tab.window);
    let submitted = false;
    tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
      if (String(args[0]).includes("/bundle-public/denied-switch")) {
        return fetch(...args).then(response => {
          submitted = true;
          return response;
        });
      }
      return fetch(...args);
    }) as typeof fetch;
    const form = document.createElement("form");
    form.action = "/bundle-public/denied-switch";
    form.method = "post";
    document.body.append(form);
    form.dispatchEvent(new tab.window.Event("submit", {
      bubbles: true,
      cancelable: true,
    }));
    await tab.waitfor(() => submitted);
    assert(tab.pathname()).equals("/bundle-public");
    assert(tab.window.history.length).equals(length);
    assert(tab.get("#bundle-marker").text()).equals("PUBLIC_ONLY_JS_MARKER");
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
    const document = tab.window.document;
    let scrolled = "";
    tab.window.HTMLElement.prototype.scrollIntoView = function () {
      scrolled = this.id;
    };
    await tab.click("button");
    csr && await tab.waitfor(() => tab.get("h1").text() === "Redirected");
    csr && await tab.waitfor(() => scrolled === "redirect-target");
    assert(tab.get("h1").text()).equals("Redirected");
    assert(tab.window.location.hash).equals("#redirect-target");
    if (csr) {
      assert(scrolled).equals("redirect-target");
      assert(tab.window.document === document).true();
    }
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
    assert(tab.window.location.hash).equals("");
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
    assert(tab.window.location.hash).equals("#redirect-target");
    assert(tab.get("h1").text()).equals("Redirected");
  });

  test.case("pathname prop reflects current page after navigation", async assert => {
    await using tab = await browser.open();
    await tab.goto("/");
    await tab.click("#pathname");
    assert(tab.get("#pathname").text()).equals("/pathname");
  });

  test.case("enhanced GET forms use native query semantics", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathnamed");
    const { document } = tab.window;
    const form = document.createElement("form");
    form.action = "/ignored";
    form.method = "post";
    form.innerHTML = `
      <input name="filter" value="first">
      <input name="filter" value="second">
      <button
        id="get-submit"
        name="intent"
        value="search"
        formaction="/pathname?discarded=yes"
        formmethod="get"
      >Search</button>
    `;
    document.body.append(form);

    let body: unknown = null;
    const fetch = tab.window.fetch.bind(tab.window);
    tab.window.fetch = ((input, init) => {
      body = init?.body;
      return fetch(input, init);
    }) as typeof fetch;

    await tab.click("#get-submit");
    await tab.waitfor(() => tab.pathname() === "/pathname");
    assert(tab.window.location.search).equals(
      "?filter=first&filter=second&intent=search",
    );
    assert(body).equals(undefined);

    await tab.back();
    await tab.waitfor(() => tab.pathname() === "/pathnamed");
    assert(tab.pathname()).equals("/pathnamed");
  });

  test.case("enhanced forms render non-2xx pages", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathnamed");
    const { document } = tab.window;
    const form = document.createElement("form");
    form.action = "/pathname";
    form.method = "get";
    form.innerHTML = "<input name=invalid value=1><button>Submit</button>";
    document.body.append(form);

    await tab.click("button");
    await tab.waitfor(() => tab.pathname() === "/pathname");
    assert(tab.get("#pathname").text()).equals("/pathname");
    assert(tab.window.location.search).equals("?invalid=1");
  });

  test.case("enhanced forms do not mount ordinary JSON errors", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathnamed");
    const { document } = tab.window;
    const form = document.createElement("form");
    form.action = "/pathname";
    form.method = "get";
    form.innerHTML = "<input name=json-error value=1><button>Submit</button>";
    document.body.append(form);

    let completed = false;
    const fetch = tab.window.fetch.bind(tab.window);
    tab.window.fetch = (async (...args) => {
      const response = await fetch(...args);
      completed = true;
      return response;
    }) as typeof fetch;

    await tab.click("button");
    await tab.waitfor(() => completed);
    assert(tab.pathname()).equals("/pathnamed");
    assert(tab.get("#pathname").text()).equals("/pathnamed");
  });

  test.case("enhanced forms leave unsupported targets native", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathnamed");
    const form = tab.window.document.createElement("form");
    form.action = "/pathname";
    form.target = "_blank";
    tab.window.document.body.append(form);
    const event = new tab.window.SubmitEvent("submit", {
      bubbles: true,
      cancelable: true,
    });
    form.dispatchEvent(event);
    assert(event.defaultPrevented).false();
  });

  test.case("navigation completion observes the new URL and DOM", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname");
    const events: { dom: string; source: string; url: string }[] = [];
    tab.window.addEventListener("primate:navigation-end", event => {
      const { source, url } = navigation_detail(event);
      const dom = tab.get("#pathname").text();
      if (is.undefined(dom)) throw new Error("Pathname marker missing");
      events.push({
        dom,
        source,
        url,
      });
    });

    await tab.click("#next");
    await tab.waitfor(() => events.length === 1);
    await tab.back();
    await tab.waitfor(() => events.length === 2);
    await tab.forward();
    await tab.waitfor(() => events.length === 3);
    await tab.back();
    await tab.waitfor(() => events.length === 4);
    await tab.click("#public-refresh");
    await tab.waitfor(() => events.length === 5);

    assert(events.map(event => event.source)).equals([
      "navigate",
      "history",
      "history",
      "history",
      "refresh",
    ]);
    assert(events.map(event => new URL(event.url).pathname)).equals([
      "/pathnamed",
      "/pathname",
      "/pathnamed",
      "/pathname",
      "/pathname",
    ]);
    assert(events.map(event => event.dom)).equals([
      "/pathnamed",
      "/pathname",
      "/pathnamed",
      "/pathname",
      "/pathname",
    ]);
    await tab.click("#shallow-navigate");
    await tab.waitfor(() => tab.window.location.search === "?filter=a");
    assert(events.length).equals(5);
  });

  test.case("client leaves special links to the browser", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname");
    const { document } = tab.window;
    const link = document.createElement("a");
    link.href = "/pathnamed";
    document.body.append(link);
    let requests = 0;
    const fetch = tab.window.fetch.bind(tab.window);
    tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
      requests++;
      return fetch(...args);
    }) as typeof fetch;

    type ClickInit = Partial<Pick<MouseEvent,
      "altKey" | "button" | "ctrlKey" | "metaKey" | "shiftKey">>;
    const click = (init: ClickInit = {}, cancelled = false) => {
      let prevented = false;
      tab.window.addEventListener("click", event => {
        prevented = event.defaultPrevented;
        event.preventDefault();
      }, { once: true });
      const event = new tab.window.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ...init,
      });
      if (cancelled) event.preventDefault();
      link.dispatchEvent(event);
      return prevented;
    };

    assert(click({}, true)).true();
    assert(click({ button: 1 })).false();
    assert(click({ metaKey: true })).false();
    assert(click({ ctrlKey: true })).false();
    assert(click({ shiftKey: true })).false();
    assert(click({ altKey: true })).false();
    link.target = "_blank";
    assert(click()).false();
    link.target = "preview";
    assert(click()).false();
    link.target = "";
    link.setAttribute("download", "");
    assert(click()).false();
    assert(requests).equals(0);

    link.removeAttribute("download");
    assert(click()).true();
    await tab.waitfor(() => tab.pathname() === "/pathnamed");
    assert(requests).equals(1);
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

  test.case("client link follows route redirect", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname");
    const link = tab.window.document.createElement("a");
    link.id = "navigation-redirect";
    link.href = "/navigation-redirect";
    tab.window.document.body.append(link);
    const fetch = tab.window.fetch.bind(tab.window);
    tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
      const url = new URL(String(args[0]), tab.window.location.href);
      if (url.pathname === "/navigation-redirect") {
        const response = new tab.window.Response(null);
        Object.defineProperties(response, {
          ok: { value: false },
          status: { value: 0 },
          type: { value: "opaqueredirect" },
        });
        return Promise.resolve(response);
      }
      return fetch(...args);
    }) as typeof fetch;

    await tab.click("#navigation-redirect");
    await tab.waitfor(() => tab.pathname() === "/redirected");
    assert(tab.get("h1").text()).equals("Redirected");
  });

  test.case("client link preserves a route redirect fragment", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname");
    const { document } = tab.window;
    const link = document.createElement("a");
    link.id = "navigation-fragment-redirect";
    link.href = "/navigation-redirect";
    document.body.append(link);
    let scrolled = "";
    tab.window.HTMLElement.prototype.scrollIntoView = function () {
      scrolled = this.id;
    };

    await tab.click("#navigation-fragment-redirect");
    await tab.waitfor(() =>
      tab.pathname() === "/redirected" && scrolled === "redirect-target",
    );
    assert(tab.window.document === document).true();
    assert(tab.window.location.hash).equals("#redirect-target");
    assert(scrolled).equals("redirect-target");
  });

  test.case("client link loads non-OK HTML response", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname");
    const link = tab.window.document.createElement("a");
    link.id = "navigation-missing";
    link.href = "/navigation-missing";
    tab.window.document.body.append(link);

    await tab.click("#navigation-missing");
    await tab.waitfor(() => tab.pathname() === "/navigation-missing");
    assert(tab.pathname()).equals("/navigation-missing");
  });

  test.case("public client refreshes the current route", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname?filter=a#current");
    const { document, history, location } = tab.window;
    const href = location.href;
    const length = history.length;
    const state = history.state;
    const revision = tab.get("#revision").text();
    delete document.documentElement.dataset.refresh;

    await tab.click("#public-refresh");
    await tab.waitfor(() =>
      document.documentElement.dataset.refresh === "true",
    );
    await tab.waitfor(() => tab.get("#revision").text() !== revision);

    assert(location.href).equals(href);
    assert(history.length).equals(length);
    assert(history.state).equals(state);
  });

  for (const fail_navigation of [false, true]) {
    const outcome = fail_navigation ? "failed" : "successful";
    const name = `background refresh waits for ${outcome} link navigation`;
    test.case(name, async assert => {
      if (!csr) return;

      await using tab = await browser.open();
      await tab.goto("/pathname");
      const { document, location } = tab.window;
      const revision = tab.get("#revision").text();
      delete document.documentElement.dataset.refresh;
      const fetch = tab.window.fetch.bind(tab.window);
      let release_refresh: (() => void) | undefined;
      let release_navigation: (() => void) | undefined;
      let original_refreshes = 0;
      let destination_refreshes = 0;
      let navigation_requests = 0;
      let prevented = false;

      tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
        const url = new URL(String(args[0]), location.href);
        if (url.pathname === "/pathname") {
          original_refreshes++;
          if (original_refreshes === 1) {
            return new Promise(resolve => {
              release_refresh = () => resolve(fetch(args[0], {
                ...args[1], signal: undefined,
              }));
            });
          }
        }
        if (url.pathname === "/pathnamed") {
          navigation_requests++;
          if (navigation_requests === 1) {
            return new Promise(resolve => {
              release_navigation = () => resolve(fail_navigation
                ? new tab.window.Response("failed", {
                  headers: {
                    "Content-Type": "application/json",
                    "Primate-Response": "view",
                  },
                  status: 500,
                })
                : fetch(args[0], { ...args[1], signal: undefined }));
            });
          }
          destination_refreshes++;
        }
        return fetch(...args);
      }) as typeof fetch;

      await tab.click("#public-refresh");
      await tab.waitfor(() => is.defined(release_refresh));
      tab.window.addEventListener("click", event => {
        if (event.target === document.getElementById("next")) {
          prevented = event.defaultPrevented;
        }
      }, { once: true });
      await tab.click("#next");
      await tab.waitfor(() => is.defined(release_navigation));
      await tab.click("#public-refresh");
      assert(prevented).true();
      assert(destination_refreshes).equals(0);

      // Observe the queued refresh before settling the stale first promise.
      release_navigation?.();
      if (fail_navigation) {
        await tab.waitfor(() => original_refreshes === 2
          && tab.get("#revision").text() !== revision
          && document.documentElement.dataset.refresh === "true", 10000);
        assert(tab.pathname()).equals("/pathname");
        assert(tab.get("#pathname").text()).equals("/pathname");
        assert(destination_refreshes).equals(0);
      } else {
        await tab.waitfor(() => tab.pathname() === "/pathnamed"
          && destination_refreshes === 1
          && document.documentElement.dataset.refresh === "true", 10000);
        assert(tab.get("#pathname").text()).equals("/pathnamed");
        assert(original_refreshes).equals(1);
      }

      const reconciled_revision = tab.get("#revision").text();
      assert(reconciled_revision === revision).false();
      release_refresh?.();
      await tab.waitfor(() =>
        document.documentElement.dataset.refresh === "false", 10000);
      assert(tab.get("#revision").text()).equals(reconciled_revision);
      assert(tab.pathname()).equals(
        fail_navigation ? "/pathname" : "/pathnamed",
      );
      assert(tab.get("#pathname").text()).equals(
        fail_navigation ? "/pathname" : "/pathnamed",
      );
    });
  }

  test.case("failed public refresh preserves current route", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname?filter=a#current");
    const { document, history, location } = tab.window;
    const href = location.href;
    const length = history.length;
    const state = history.state;
    const revision = tab.get("#revision").text();
    const fetch = tab.window.fetch.bind(tab.window);
    delete document.documentElement.dataset.refresh;
    tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
      const url = new URL(String(args[0]), location.href);
      if (url.pathname === "/pathname") {
        return Promise.resolve(new tab.window.Response("failed", {
          headers: { "content-type": "application/json" },
          status: 500,
        }));
      }
      return fetch(...args);
    }) as typeof fetch;

    await tab.click("#public-refresh");
    await tab.waitfor(() =>
      document.documentElement.dataset.refresh === "false",
    );

    assert(tab.get("#revision").text()).equals(revision);
    assert(location.href).equals(href);
    assert(history.length).equals(length);
    assert(history.state).equals(state);
  });

  test.case("non-JSON public refresh preserves current route", async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/pathname?filter=a#current");
    const { document, history, location } = tab.window;
    const href = location.href;
    const length = history.length;
    const state = history.state;
    const revision = tab.get("#revision").text();
    const fetch = tab.window.fetch.bind(tab.window);
    delete document.documentElement.dataset.refresh;
    tab.window.fetch = ((...args: Parameters<typeof fetch>) => {
      const url = new URL(String(args[0]), location.href);
      if (url.pathname === "/pathname") {
        return Promise.resolve(new tab.window.Response("failed", {
          headers: { "content-type": "text/html" },
          status: 500,
        }));
      }
      return fetch(...args);
    }) as typeof fetch;

    await tab.click("#public-refresh");
    await tab.waitfor(() =>
      document.documentElement.dataset.refresh === "false"
    );

    assert(tab.get("#revision").text()).equals(revision);
    assert(location.href).equals(href);
    assert(history.length).equals(length);
    assert(history.state).equals(state);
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

    test.case("client forms serialize structured JSON", async assert => {
      await using tab = await browser.open();
      await tab.goto("/route-client/json");
      await tab.click("#structured-send");
      await tab.waitfor(() => tab.get("#structured-result").exists());
      assert(tab.get("#structured-result").json()).equals({
        label: "valid",
        notifications: {
          enabled: true,
          channels: ["email", "push"],
          preferences: { desktop: true, bell: false, mode: "quiet" },
        },
      });

      await tab.set("#structured-label", "x");
      await tab.click("#structured-send");
      await tab.waitfor(() => tab.get("#structured-error").exists());
      assert(tab.get("#structured-error").text()).equals("min 3 characters");

      await tab.set("#structured-label", "valid");
      await tab.set("#structured-mode", "x");
      await tab.click("#structured-send");
      await tab.waitfor(() => tab.get("#structured-nested-error").exists());
      assert(tab.get("#structured-nested-error").text())
        .equals("min 3 characters");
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

    if (dirname.endsWith("/apps/svelte/test")) {
      test.case("eventless submission uses its mounted form", async assert => {
        await using tab = await browser.open();
        await tab.goto("/form");
        await tab.click("#programmatic-submit");
        await tab.waitfor(() => tab.get("#submitted").exists());
        assert(tab.get("#submitted").text()).equals("saved");
      });

      test.case("eventless submission diagnoses a missing form",
        async assert => {
          await using tab = await browser.open();
          await tab.goto("/form");
          const warnings: unknown[][] = [];
          const warn = tab.window.console.warn;
          tab.window.console.warn = (...values: unknown[]) => {
            warnings.push(values);
          };

          try {
            tab.window.document.querySelector("form")?.remove();
            await tab.click("#programmatic-submit");
            await tab.click("#programmatic-submit");

            assert(warnings.length).equals(1);
            assert(String(warnings[0][0]).includes(
              "no mounted <form id=",
            )).true();
            assert(tab.get("#submitted").exists()).false();
          } finally {
            tab.window.console.warn = warn;
          }
        });
    }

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
      let destination = "";
      let source = "";
      tab.window.addEventListener("primate:navigation-end", event => {
        source = navigation_detail(event).source;
        const heading = tab.get("h1").text();
        if (is.undefined(heading)) throw new Error("Heading missing");
        destination = heading;
      });
      await tab.click("#send");
      await tab.waitfor(() =>
        tab.pathname() === "/redirected" && tab.get("h1").text() === "Redirected",
      );
      assert(tab.pathname()).equals("/redirected");
      assert(tab.get("h1").text()).equals("Redirected");
      assert(source).equals("form");
      assert(destination).equals("Redirected");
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
