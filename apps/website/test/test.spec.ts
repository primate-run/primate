import go_release from "../config/go-release.ts";
import test from "@primate/test";
import env from "@rcompat/env";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import p from "pema";
import ParseError from "pema/ParseError";

const browser = test.setup(import.meta.dirname);
const csr = env.try("CSR") !== "0";

type TestWindow = Awaited<ReturnType<typeof browser.open>>["window"];
type Document = TestWindow["document"];
type Element = InstanceType<TestWindow["Element"]>;
type HTMLButtonElement = InstanceType<TestWindow["HTMLButtonElement"]>;
type HTMLElement = InstanceType<TestWindow["HTMLElement"]>;
type HTMLLinkElement = InstanceType<TestWindow["HTMLLinkElement"]>;
type HTMLScriptElement = InstanceType<TestWindow["HTMLScriptElement"]>;

test.ended(() => browser.close());

const description = (document: Document) => document.head
  .querySelector('meta[name="description"]')?.getAttribute("content");

test.case("homepage tabs leave space around their code", async assert => {
  await using tab = await browser.open();
  await tab.goto("/");
  const panels = tab.window.document.querySelectorAll(
    ".feature__demo .tabbed .tabs pre",
  );
  assert(panels.length > 0).true();
  for (const panel of panels) {
    const style = tab.window.getComputedStyle(panel);
    assert(parseFloat(style.paddingTop) > 0).true();
    assert(parseFloat(style.paddingLeft) > 0).true();
  }
});

test.case("resolves deferred homepage guides", async assert => {
  if (!csr) return;
  await using tab = await browser.open();
  await tab.goto("/blog");

  await tab.click('a[href="/"]');
  await tab.waitfor(() => tab.get(".hero").exists());
  await tab.waitfor(() => tab.get(".example-groups").exists(), 5000);

  assert(tab.get(".guides-pending").exists()).false();
});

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

  await tab.click('a[href="/docs"]');
  await tab.waitfor(() => document.title === "Primate — What is Primate?");
  assert(tab.pathname()).equals("/docs");
  assert(tab.get("main article").exists()).true();

  await tab.click('a[href="/api"]');
  await tab.waitfor(() => document.title === "Primate — API Reference");
  assert(tab.pathname()).equals("/api");
  assert(tab.get("main article").exists()).true();

  await tab.click('a[href="/guides"]');
  await tab.waitfor(() => tab.pathname() === "/guides");
  assert(tab.get("main.guides").exists()).true();
});

test.case("grouped website sections preserve public URLs", async assert => {
  await using tab = await browser.open();
  const pages = [
    ["/guides", "main.guides"],
    ["/guides/requests/read-body", "h1.guide-title"],
    ["/docs", "main article"],
    ["/docs/routing", "main article"],
    ["/api", "main article"],
    ["/api/route", "main article"],
    ["/api/request", "main article"],
    ["/api/response", "main article"],
    ["/api/session", "main article"],
    ["/api/i18n", "main article"],
    ["/api/navigate", "main article"],
    ["/api/events", "main article"],
    ["/api/test", "main article"],
    ["/api/app", "main article"],
    ["/api/module", "main article"],
    ["/api/store", "main article"],
    ["/api/db", "main article"],
    ["/api/changelog", "main article"],
    ["/api/changelog/core", "main article"],
    ["/api/changelog/pema", "main article"],
    ["/blog", "main.blog"],
    ["/blog/primate-042", "article.blog"],
  ] as const;

  for (const [pathname, selector] of pages) {
    await tab.goto(pathname);
    assert(tab.pathname()).equals(pathname);
    assert(tab.get(selector).exists()).true();
  }

  const feed = await tab.fetch("/blog.rss");
  assert(feed.status).equals(200);
  assert(feed.headers.get("content-type") ?? "")
    .includes("application/rss+xml");
  const source = await feed.text();
  assert(source).includes("<title>Primate Blog</title>");
  const document = new tab.window.DOMParser().parseFromString(
    source,
    "application/xml",
  );
  assert(document.querySelector("parsererror")).equals(null);
  assert(is.null(document.querySelector("rss > channel > item"))).false();
});

test.case("response docs render supported language tabs", async assert => {
  await using tab = await browser.open();
  for (const path of ["/api/response", "/docs/responses"]) {
    await tab.goto(path);
    const { document } = tab.window;
    const tabs = [...document.querySelectorAll(".tabbed")];
    assert(tabs.length > 0).true();
    const websocket = tabs.find(element =>
      element.textContent.includes("Response.WS.Actions"));
    assert(is.null(websocket)).false();
    for (const language of ["TypeScript", "Go", "Kotlin", "Python", "Ruby"]) {
      assert([...(websocket?.querySelectorAll(".captions button") ?? [])]
        .some(button => button.textContent.trim() === language)).true();
    }
    assert(websocket?.querySelectorAll("pre.shiki").length).equals(5);
    const page = tabs.find(element =>
      element.textContent.includes("Response.Page("));
    assert(is.null(page)).false();
    for (const language of ["Go", "Kotlin", "Python", "Ruby"]) {
      assert([...(page?.querySelectorAll(".captions button") ?? [])]
        .some(button => button.textContent.trim() === language)).true();
    }
  }
});

test.case("Kotlin backend guide renders setup and route snippets",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/guides/backends/add-a-kotlin-backend");
    const { document } = tab.window;
    assert(tab.pathname()).equals("/guides/backends/add-a-kotlin-backend");
    assert(document.querySelector("h1.guide-title")?.textContent)
      .equals("Add a Kotlin backend");
    const rows = [...document.querySelectorAll("main.guide .guide-row")];
    assert(rows.length).equals(5);
    for (const [index, heading] of [
      "1) Install",
      "2) Configure Gradle",
      "3) Configure Primate",
      "4) Write a route",
    ].entries()) {
      assert(rows[index + 1]?.querySelector("h3")?.textContent.trim()
        .startsWith(heading)).true();
      assert(is.null(rows[index + 1]?.querySelector(".guide-code pre.shiki")))
        .false();
    }
    const snippets = [...document.querySelectorAll("main.guide pre.shiki")];
    assert(snippets.length).equals(5);
    for (const text of [
      "@primate/kotlin",
      "mavenCentral()",
      "run.primate:kotlin:0.7.0",
      "modules: [kotlin()]",
      "Route.get",
    ]) {
      assert(snippets.some(snippet => snippet.textContent.includes(text)))
        .true();
    }
    for (const href of ["/docs/kotlin", "/docs/backend", "/api/response"]) {
      assert(is.null(document.querySelector(`main.guide a[href="${href}"]`)))
        .false();
    }
    await tab.goto("/guides");
    assert(is.null(tab.window.document.querySelector(
      'a[href="/guides/backends/add-a-kotlin-backend"]',
    ))).false();
  });

test.case("docs menu lists supported frontends, not retired ones",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/docs/frontend");
    const { document } = tab.window;
    for (const name of ["html", "web-components"]) {
      const href = `/docs/${name}`;
      assert(document.querySelector(`.sidebar a[href="${href}"]`)).equals(null);
    }
    for (const name of ["angular", "htmx", "marko", "react", "svelte"]) {
      assert(is.null(document.querySelector(
        `.sidebar a[href="/docs/${name}"]`,
      ))).false();
    }
  });

test.case("Go module proxy uses Repopack release discovery", async assert => {
  await using tab = await browser.open();
  const metadata = await tab.fetch("/go?go-get=1");
  assert(metadata.status).equals(200);
  assert(metadata.headers.get("content-type") ?? "").includes("text/html");
  assert(await metadata.text()).includes(
    'content="primate.run/go mod https://primate.run"',
  );

  const redirect = await tab.fetch("/go", { redirect: "manual" });
  assert(redirect.status).equals(302);
  assert(redirect.headers.get("location")).equals("/docs/go");

  const list = await tab.fetch("/primate.run/go/@v/list");
  assert(list.status).equals(200);
  const versions = (await list.text()).trim().split("\n");
  assert(list.headers.get("cache-control") ?? "").equals("public, max-age=60");

  const latest = await tab.fetch("/primate.run/go/@latest");
  assert(latest.status).equals(200);
  assert(versions).includes((await latest.json()).Version);
  assert(latest.headers.get("cache-control") ?? "")
    .equals("public, max-age=60");

  const invalid = await tab.fetch("/primate.run/go/@v/current.zip");
  assert(invalid.status).equals(404);
});

test.case("Go module proxy resolves the public stable channel by number",
  async assert => {
    const channels = "https://repopack.com/api/v0/projects/primate/releases"
      + "/products/primate-go/channels";
    const requests: string[] = [];
    const artifacts = [
      { name: "primate.run/go/@v/list", url: "/go-list" },
      { name: "primate.run/go/@latest", url: "/go-latest" },
    ];
    const fetcher: typeof fetch = async input => {
      const url = String(input);
      requests.push(url);
      if (url === channels) return Response.json({
        channels: [{ id: 2, name: "preview" }, { id: 7, name: "stable" }],
      });
      if (url === `${channels}/id-7`) return Response.json({
        release: { artifacts },
      });
      if (url === "https://repopack.com/go-list") {
        return new Response("v0.7.0\n");
      }
      if (url === "https://repopack.com/go-latest") {
        return new Response('{"Version":"v0.7.0"}');
      }
      throw new Error(`unexpected release request: ${url}`);
    };

    const list = await go_release.current(
      "primate.run/go/@v/list", "text/plain", fetcher,
    );
    assert(list?.status).equals(200);
    assert(await list!.text()).equals("v0.7.0\n");
    assert(list!.headers.get("cache-control")).equals("public, max-age=60");

    const latest = await go_release.current(
      "primate.run/go/@latest", "application/json", fetcher,
    );
    assert(latest?.status).equals(200);
    assert(await latest!.json()).equals({ Version: "v0.7.0" });
    assert(requests).equals([
      channels, `${channels}/id-7`, "https://repopack.com/go-list",
      channels, `${channels}/id-7`, "https://repopack.com/go-latest",
    ]);

    const missing = await go_release.current(
      "primate.run/go/@latest", "application/json",
      async () => Response.json({ channels: [] }),
    );
    assert(missing).equals(null);

    const unavailable = await go_release.current(
      "primate.run/go/@latest", "application/json",
      async () => new Response("upstream error", { status: 503 }),
    );
    assert(unavailable?.status).equals(502);
  });

test.case("API overview links every public reference", async assert => {
  await using tab = await browser.open();
  await tab.goto("/api");
  const { document } = tab.window;

  assert(tab.pathname()).equals("/api");
  assert(document.title).equals("Primate — API Reference");
  assert(document.querySelector('.navbar a[href="/api"]')
    ?.getAttribute("aria-current"))
    .equals("page");
  assert(document.querySelector('.sidebar a[href="/api"]')
    ?.getAttribute("aria-current"))
    .equals("page");
  assert([...document.querySelectorAll(".sidebar li.heading")]
    .map(heading => heading.textContent.trim()))
    .equals(["API", "Changelogs"]);
  const references = [
    "/api/app",
    "/api/module",
    "/api/route",
    "/api/request",
    "/api/response",
    "/api/session",
    "/api/i18n",
    "/api/store",
    "/api/db",
    "/api/navigate",
    "/api/events",
    "/api/test",
    "/api/changelog",
    "/api/changelog/core",
    "/api/changelog/pema",
  ];
  assert([...document.querySelectorAll<HTMLAnchorElement>(
    'main article > ul > li > a[href^="/api/"]',
  )].map(link => link.getAttribute("href"))).equals(references);
  assert([...document.querySelectorAll<HTMLAnchorElement>(
    '.sidebar a[href^="/api/"]',
  )].map(link => link.getAttribute("href"))).equals(references);
});

test.case("API import bindings link to their own reference sections",
  async assert => {
    await using tab = await browser.open();
    const imports = [
      ["app", ["app", "AppFacade"]],
      ["db", ["DB"]],
      ["i18n", ["I18NConfig"]],
      ["module", ["Module"]],
      ["navigate", ["navigate", "NavigationOptions",
        "NavigationEventDetail", "NavigationListener", "NavigationSource"]],
      ["request", ["RequestFacade"]],
      ["response", ["ResponseDeferred", "ResponseFunction", "ServeApp"]],
      ["route", ["route"]],
      ["session", ["session"]],
      ["store", ["store"]],
      ["test", ["test", "TestApp"]],
    ] as const;

    for (const [page, names] of imports) {
      await tab.goto(`/api/${page}`);
      const { document } = tab.window;
      const top = document.querySelector("main article pre");
      const links = [...top!.querySelectorAll<HTMLAnchorElement>("a.api-type")];
      assert(links.map(link => link.textContent)).equals(names);
      for (const link of links) {
        const href = link.getAttribute("href")!;
        assert(href.startsWith("#")).true();
        assert(is.null(document.getElementById(href.slice(1)))).false();
      }
      assert(top?.textContent).includes(
        page === "module" ? '"primate"' : `"primate/${page}"`,
      );
    }

    await tab.goto("/api/test");
    const { document } = tab.window;
    assert(document.querySelector('main article pre a[href="#test"]')
      ?.textContent).equals("test");
    assert(document.querySelector('main article pre a[href="#testapp"]')
      ?.textContent).equals("TestApp");
    assert(document.querySelector('main article pre a[href*="primate/test"]'))
      .equals(null);
  });

test.case("package changelog renders its owned release history",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/api/changelog");
    const { document } = tab.window;

    assert(tab.pathname()).equals("/api/changelog");
    assert(document.title).equals("Primate — Package changelog");
    assert(document.querySelector('.sidebar a[href="/api/changelog"]')
      ?.getAttribute("aria-current"))
      .equals("page");
    assert(is.null(document.getElementById("0-44-0-2026-11-01"))).false();
    assert(is.null(document.querySelector(
      '.sidebar a[href="/api/changelog#0-44-0-2026-11-01"]',
    ))).false();
    assert(is.null(document.querySelector(
      'main article a[href="https://primate.run/blog/primate-044"]',
    ))).false();

    const source = await tab.fetch("/api/changelog.md");
    assert(source.status).equals(200);
    const markdown = await source.text();
    assert(markdown).includes("# Package changelog");
    const owned = await fs.ref(import.meta.dirname)
      .join("../../../packages/primate/CHANGELOG.md").text();
    assert(markdown).equals(owned);
    assert(markdown).not.includes(
      "JSON request-body fields now require top-level object schemas",
    );
    const missing = await tab.fetch("/api/sqlite/changelog");
    assert(missing.status).equals(404);
});

test.case("Core and Pema changelogs render their package-owned sources",
  async assert => {
    await using tab = await browser.open();
    for (const [name, label, title, version] of [
      ["core", "Core", "@primate/core changelog", "0-14-1-2026-11-13"],
      ["pema", "Pema", "Pema changelog", "0-14-2-2026-11-14"],
    ]) {
      const path = `/api/changelog/${name}`;
      await tab.goto(path);
      const { document } = tab.window;
      assert(document.title).equals(`Primate — ${title}`);
      const current = document.querySelector(
        `.sidebar a[href="${path}"]`,
      );
      assert(current?.textContent).equals(label);
      assert(current?.getAttribute("aria-current")).equals("page");
      assert(is.null(document.getElementById(version))).false();
      assert(is.null(document.querySelector(
        `.sidebar a[href="${path}#${version}"]`,
      ))).false();
      const source = await tab.fetch(`${path}.md`);
      assert(source.status).equals(200);
      const owned = await fs.ref(import.meta.dirname)
        .join(`../../../packages/${name}/CHANGELOG.md`).text();
      assert(await source.text()).equals(owned);
    }
    for (const name of ["missing", "sqlite", "__proto__", "constructor"]) {
      for (const extension of ["", ".md"]) {
        const response = await tab.fetch(`/api/changelog/${name}${extension}`);
        assert(response.status).equals(404);
      }
    }
  });

test.case("package changelog links navigate client-side", async assert => {
  if (!csr) return;
  await using tab = await browser.open();
  await tab.goto("/api/changelog");
  for (const [path, title] of [
    ["/api/changelog/core", "@primate/core changelog"],
    ["/api/changelog/pema", "Pema changelog"],
    ["/api/changelog", "Package changelog"],
  ]) {
    await tab.click(`.sidebar a[href="${path}"]`);
    await tab.waitfor(() => tab.pathname() === path);
    assert(tab.window.document.title).equals(`Primate — ${title}`);
    assert(tab.get("main article h1").text()).includes(title);
    assert(tab.window.document.querySelector(`.sidebar a[href="${path}"]`)
      ?.getAttribute("aria-current"))
      .equals("page");
  }
});

test.case("Store API matches the public application surface", async assert => {
  await using tab = await browser.open();
  await tab.goto("/api/store");
  const { document } = tab.window;

  assert(document.title).equals("Primate — Store API");
  assert(document.querySelector('.navbar a[href="/api"]')
    ?.getAttribute("aria-current"))
    .equals("page");
  assert(is.null(document.querySelector('.sidebar a[href="/api/store"]')))
    .false();
  assert([...document.querySelectorAll(".sidebar li.heading")]
    .map(heading => heading.textContent.trim()))
    .equals(["API", "Changelogs"]);
  assert(document.querySelector('.sidebar a[href="/api/store"]')
    ?.getAttribute("aria-current"))
    .equals("page");
  const article = document.querySelector("main article")?.textContent ?? "";
  for (const expected of [
    "primate/store",
    "function store<",
    "declare class Store<",
    "find<",
    "insert(record",
    "update(pkv",
    "delete(pkv",
  ]) assert(article).includes(expected);

  const members = [
    ["store()", "store"],
    ["store.key.primary()", "store-key-primary"],
    ["store.key.foreign()", "store-key-foreign"],
    ["store.relation.one()", "store-relation-one"],
    ["store.relation.many()", "store-relation-many"],
    ["store.relation.is()", "store-relation-is"],
    ["Store type", "store-type"],
    ["Store.Insert type property", "store-insert-type-property"],
    ["Store.Schema type property", "store-schema-type-property"],
    ["Store.infer", "store-infer"],
    ["Store.schema", "store-schema"],
    ["Store.table", "store-table"],
    ["Store.db", "store-db"],
    ["Store.pk", "store-pk"],
    ["Store.types", "store-types"],
    ["Store.migrate", "store-migrate"],
    ["Store.id", "store-id"],
    ["Store.create()", "store-create"],
    ["Store.drop()", "store-drop"],
    ["Store.count()", "store-count"],
    ["Store.has()", "store-has"],
    ["Store.get()", "store-get"],
    ["Store.try()", "store-try"],
    ["Store.find()", "store-find"],
    ["Store.first()", "store-first"],
    ["Store.insert()", "store-insert"],
    ["Store.update()", "store-update"],
    ["Store.delete()", "store-delete"],
    ["Store.extend()", "store-extend"],
    ["Store.toJSON()", "store-tojson"],
  ] as const;
  const headings = [...document.querySelectorAll("main article h2")]
    .map(heading => heading.textContent.trim());
  for (const [member, slug] of members) {
    assert(headings.includes(member)).true();
    const href = `/api/store#${slug}`;
    assert(is.null(document.querySelector(`.sidebar a[href="${href}"]`)))
      .false();
  }

  const blocks = [...document.querySelectorAll("main article pre")];
  const has_signature = blocks.find(block =>
    block.textContent.includes("has(pkv: PKV<T>)"))!;
  assert(has_signature.querySelector<HTMLAnchorElement>(
    'a.api-type[href="#pkv-t"]',
  )?.textContent).equals("PKV");
  assert(has_signature.textContent).includes(
    "has(pkv: PKV<T>): Promise<boolean>;",
  );

  const get_signature = blocks.find(block =>
    block.textContent.includes("get(pkv: PKV<T>)"))!;
  for (const href of ["#pkv-t", "#schema-t", "#select-t", "#withinput-r"]) {
    assert(is.null(get_signature.querySelector(`a.api-type[href="${href}"]`)))
      .false();
  }
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    "main article pre a.api-type",
  )) {
    const href = link.getAttribute("href")!;
    if (href === "/api/db#db") {
      assert(link.textContent).equals("DB");
      continue;
    }
    if (href === "https://js.stdlib.run/api/type#dict") {
      assert(link.textContent).equals("Dict");
      continue;
    }
    assert(/^(#|\/api\/store#)/.test(href)).true();
    assert(is.null(document.querySelector(new URL(link.href).hash))).false();
  }

  const example = blocks.find(block =>
    block.textContent.includes("const posts = await Post.find"))!;
  assert(is.null(example.querySelector("a.api-type"))).true();
  assert(is.null(document.querySelector(
    'main article a[href="/docs/stores"]',
  ))).false();

  const markdown = await tab.fetch("/api/store.md");
  assert(markdown.status).equals(200);
  assert(await markdown.text()).includes("## `Store.find()`");
  const removed = await tab.fetch("/api/sqlite");
  assert(removed.status).equals(404);
  const guide = await tab.fetch("/docs/stores");
  assert(guide.status).equals(200);
  assert(await guide.text()).includes('href="/api/store"');

  for (const width of [1200, 428, 390]) {
    tab.resize(width);
    await tab.goto("/api/store");
    const current_document = tab.window.document;
    const menu = current_document.querySelector<HTMLButtonElement>(
      "#docs-menu-button",
    )!;
    assert(tab.window.getComputedStyle(menu).display).equals("flex");
    assert(menu.getAttribute("aria-label"))
      .equals("Open API reference navigation");
    assert(current_document.documentElement.scrollWidth <= width).true();
  }
});

test.case("DB API documents the public database type", async assert => {
  await using tab = await browser.open();
  await tab.goto("/api/db");
  const { document } = tab.window;
  assert(document.title).equals("Primate — Database API");
  assert(document.querySelector("#db")?.textContent.trim()).equals("DB");
  assert(document.querySelector('.sidebar a[href="/api/db"]')
    ?.getAttribute("aria-current")).equals("page");
  assert(document.querySelector("main article")?.textContent)
    .includes('import type { DB } from "primate/db"');
  assert(document.querySelector("main article")?.textContent)
    .includes("DB<Client = unknown>");
  assert(document.querySelector("main article")?.textContent)
    .includes("createMany()");
  assert(is.null(document.querySelector(
    'main article a[href="/docs/stores#configure-a-database"]',
  ))).false();

  for (const path of ["/api/app", "/api/store"]) {
    await tab.goto(path);
    assert(is.null(tab.window.document.querySelector(
      'main article pre a.api-type[href="/api/db#db"]',
    ))).false();
  }

  await tab.goto("/api/i18n");
  assert(tab.window.document.querySelector("main article")?.textContent)
    .includes('import type { I18NConfig } from "primate/i18n"');
});

test.case("Route API exposes its linked public contract", async assert => {
  await using tab = await browser.open();
  await tab.goto("/api/route");
  const { document } = tab.window;

  assert(document.title).equals("Primate — Route API");
  assert(document.querySelector('.sidebar a[href="/api/route"]')
    ?.getAttribute("aria-current"))
    .equals("page");
  for (const href of ["/api/route", "/api/store"]) {
    assert(is.null(document.querySelector(`.sidebar a[href="${href}"]`)))
      .false();
  }
  assert(is.null(document.querySelector('.sidebar a[href="/api/router"]')))
    .true();

  const route_members = [
    ["route()", "route"],
    ["route.with()", "route-with"],
    ["route.hook()", "route-hook"],
    ["Browser route methods", "browser-route-methods"],
    ["Method", "method"],
    ["RouteHandlers", "routehandlers"],
    ["RouteHandler", "routehandler"],
    ["ResponseLike", "responselike"],
    ["RouteOptions", "routeoptions"],
    ["NarrowedRequest", "narrowedrequest"],
    ["WithResult", "withresult"],
    ["Routes", "routes"],
    ["RouteMethod", "routemethod"],
    ["HookFn", "hookfn"],
    ["ClientRoute", "clientroute"],
    ["ClientMethod", "clientmethod"],
    ["RequestMeta", "requestmeta"],
  ] as const;
  const route_headings = [...document.querySelectorAll("main article h2")]
    .map(heading => heading.textContent.trim());
  for (const [member, slug] of route_members) {
    assert(route_headings.includes(member)).true();
    assert(is.null(document.querySelector(
      `.sidebar a[href="/api/route#${slug}"]`,
    ))).false();
  }

  const route_blocks = [...document.querySelectorAll("main article pre")];
  const with_signature = route_blocks.find(block =>
    block.textContent.includes("function with<O extends RouteOptions"))!;
  for (const href of [
    "/api/route#routeoptions",
    "/api/route#responselike",
    "/api/route#routehandler",
  ]) {
    assert(is.null(with_signature.querySelector(
      `a.api-type[href="${href}"]`,
    ))).false();
  }
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    'main article pre a.api-type[href^="/api/route#"]',
  )) {
    const slug = new URL(link.href).hash;
    assert(is.null(document.querySelector(slug))).false();
  }
  const route_example = route_blocks.find(block =>
    block.textContent.includes('import route from "primate/route"'))!;
  assert(route_example.querySelector("a.api-type")?.getAttribute("href"))
    .equals("#route");
  const hook_info = document.querySelector("main article .info")?.textContent
    ?? "";
  assert(hook_info).includes("Hook files only.");
  assert(hook_info).includes("A build fails");
  assert(is.null(document.querySelector(
    'main article a[href="/docs/routing"]',
  ))).false();

  const markdown = await tab.fetch("/api/route.md");
  assert(markdown.status).equals(200);
  const markdown_source = await markdown.text();
  assert(markdown_source).includes("```ts api-types");
  assert(markdown_source).not.includes("route.connect");
  assert(markdown_source).not.includes("connect(path:");

  const router = await tab.fetch("/api/router");
  assert(router.status).equals(404);
  const guide = await tab.fetch("/docs/routing");
  const guide_html = await guide.text();
  assert(guide.status).equals(200);
  assert(guide_html).includes('href="/api/route"');
  assert(guide_html).not.includes('href="/api/router"');
});

test.case("Route API authentication example awaits configured session",
  async assert => {
    await using tab = await browser.open();
    const markdown = await tab.fetch("/api/route.md");
    const source = (await markdown.text())
      .match(/```ts\n(\/\/ routes\/admin\/\+hook\.ts[\s\S]*?)```/)?.[1];
    if (is.undefined(source)) throw new Error("Missing Route API auth hook");

    type AuthHook = (request: Request, next: (request: Request) => Response)
      => Promise<Response>;
    for (const [data, status] of [
      [undefined, 401], [{}, 401], [{ user_id: 42 }, 200],
    ] as const) {
      const session = `export default { async try() {
        await Promise.resolve(); return ${JSON.stringify(data)};
      } };`;
      // Execute the documented hook, replacing only its imports. The async
      // session stub exposes a missing await; the request has no session API.
      const executable = source
        .replace('from "@/config/session"', `from ${JSON.stringify(
          `data:text/javascript,${encodeURIComponent(session)}`,
        )}`)
        .replace('from "primate/route"',
          `from ${JSON.stringify(import.meta.resolve("primate/route"))}`)
        .replace('from "@rcompat/is"',
          `from ${JSON.stringify(import.meta.resolve("@rcompat/is"))}`);
      const { default: hook } = await import(
        `data:text/javascript,${encodeURIComponent(executable)}`,
      ) as { default: AuthHook };
      const request = new Request("https://example.test/admin");
      let calls = 0;
      const response = await hook(request, received => {
        assert(received).equals(request);
        calls++;
        return new Response("allowed");
      });
      assert(response.status).equals(status);
      assert(calls).equals(status === 200 ? 1 : 0);
    }
  });

test.case("Request API exposes the application request contract",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/api/request");
    const { document } = tab.window;

    assert(document.title).equals("Primate — Request API");
    assert(document.querySelector('.sidebar a[href="/api/request"]')
      ?.getAttribute("aria-current"))
      .equals("page");
    for (const href of [
      "/api/route",
      "/api/request",
      "/api/store",
    ]) {
      assert(is.null(document.querySelector(`.sidebar a[href="${href}"]`)))
        .false();
    }
    assert(is.null(document.querySelector('.sidebar a[href="/api/router"]')))
      .true();

    const members = [
      ["RequestFacade", "requestfacade"],
      ["request.method", "request-method"],
      ["request.body", "request-body"],
      ["request.path", "request-path"],
      ["request.query", "request-query"],
      ["request.headers", "request-headers"],
      ["request.cookies", "request-cookies"],
      ["request.original", "request-original"],
      ["request.target", "request-target"],
      ["request.url", "request-url"],
      ["request.forward()", "request-forward"],
      ["request.context.has()", "request-context-has"],
      ["request.context.try()", "request-context-try"],
      ["request.context.get()", "request-context-get"],
      ["request.context.set()", "request-context-set"],
      ["request.context.delete()", "request-context-delete"],
      ["request.toJSON()", "request-tojson"],
      ["RequestBody", "requestbody"],
      ["RequestBody.json()", "requestbody-json"],
      ["RequestBody.form()", "requestbody-form"],
      ["RequestBody.formEntries()", "requestbody-formentries"],
      ["RequestBody.multipart()", "requestbody-multipart"],
      ["RequestBody.text()", "requestbody-text"],
      ["RequestBody.blob()", "requestbody-blob"],
      ["RequestBag", "requestbag"],
      ["RequestBag.raw", "requestbag-raw"],
      ["RequestBag.size", "requestbag-size"],
      [
        "RequestBag[Symbol.iterator]()",
        "requestbag-symbol-iterator",
      ],
      ["RequestBag.get()", "requestbag-get"],
      ["RequestBag.try()", "requestbag-try"],
      ["RequestBag.has()", "requestbag-has"],
      ["RequestBag.toString()", "requestbag-tostring"],
      ["RequestBag.toJSON()", "requestbag-tojson"],
      ["RequestView", "requestview"],
    ] as const;
    const headings = [...document.querySelectorAll<HTMLElement>(
      "main article h2",
    )];
    for (const [member, slug] of members) {
      assert(headings.some(heading =>
        heading.textContent.trim() === member && heading.id === slug,
      )).true();
      assert(is.null(document.querySelector(
        `.sidebar a[href="/api/request#${slug}"]`,
      ))).false();
    }

    const facade = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes("type RequestFacade ="))!;
    for (const href of [
      "/api/route#method",
      "/api/request#requestbody",
      "/api/request#requestbag",
      "/api/request#requestfacade",
      "/api/request#requestview",
    ]) {
      assert(is.null(facade.querySelector(`a.api-type[href="${href}"]`)))
        .false();
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      'main article pre a.api-type[href^="/api/request#"]',
    )) {
      assert(is.null(document.querySelector(new URL(link.href).hash))).false();
    }
    assert(is.null(document.querySelector(
      'main article a[href="/docs/requests"]',
    ))).false();

    const markdown = await tab.fetch("/api/request.md");
    assert(markdown.status).equals(200);
    assert(await markdown.text()).includes("## `request.forward()`");
    const guide = await tab.fetch("/docs/requests");
    const guide_html = await guide.text();
    assert(guide.status).equals(200);
    assert(guide_html).includes('href="/api/request"');
    assert(guide_html.includes("RequestBody reference")).false();
  });

test.case("App and Module APIs are navigable",
  async assert => {
    await using tab = await browser.open();
    const pages = [
      ["/api/app", "Primate — App API", [
        ["app()", "app"],
        ["ConfigInput", "configinput"],
        ["input.build.external", "input-build-external"],
        ["input.conditions", "input-conditions"],
        ["input.client", "input-client"],
        ["input.http.csp", "input-http-csp"],
        ["input.http.headers", "input-http-headers"],
        ["input.http.host", "input-http-host"],
        ["input.http.port", "input-http-port"],
        ["input.http.timeout", "input-http-timeout"],
        ["input.http.ssl", "input-http-ssl"],
        ["input.http.static.root", "input-http-static-root"],
        ["input.livereload", "input-livereload"],
        ["input.migrations", "input-migrations"],
        ["input.env.schema", "input-env-schema"],
        ["input.i18n", "input-i18n"],
        ["input.loaders", "input-loaders"],
        ["input.entrypoints", "input-entrypoints"],
        ["input.modules", "input-modules"],
        ["Returned application facade", "returned-application-facade"],
        ["AppFacade", "appfacade"],
        ["app.i18n", "app-i18n"],
        ["app.config()", "app-config"],
        ["app.migrate()", "app-migrate"],
        ["MigrationDeclaration", "migrationdeclaration"],
        ["app.env()", "app-env"],
        ["app.views", "app-views"],
        ["ViewBag", "viewbag"],
        ["app.root", "app-root"],
        ["app.log", "app-log"],
        ["AppLogger", "applogger"],
        ["Browser availability", "browser-availability"],
      ]],
      ["/api/module", "Primate — Module API", [
        ["Module", "module"],
        ["Module.name", "module-name"],
        ["Module.setup()", "module-setup"],
        ["Setup", "setup"],
        ["setup.onInit()", "setup-oninit"],
        ["setup.onBuild()", "setup-onbuild"],
        ["setup.onServe()", "setup-onserve"],
        ["setup.onHandle()", "setup-onhandle"],
        ["setup.onRoute()", "setup-onroute"],
        ["setup.onLog()", "setup-onlog"],
        ["setup.onError()", "setup-onerror"],
        ["RequestError", "requesterror"],
        ["RequestErrorPhase", "requesterrorphase"],
        ["RequestErrorFrame", "requesterrorframe"],
      ]],
    ] as const;

    for (const [pathname, title, members] of pages) {
      await tab.goto(pathname);
      const { document } = tab.window;
      assert(document.title).equals(title);
      assert(document.querySelector(`.sidebar a[href="${pathname}"]`)
        ?.getAttribute("aria-current"))
        .equals("page");
      const ids = new Set(
        [...document.querySelectorAll<HTMLElement>("main article h2")]
          .map(heading => heading.id),
      );
      for (const [member, slug] of members) {
        const heading = document.querySelector<HTMLElement>(`#${slug}`);
        assert(heading?.textContent.trim()).equals(member);
        assert(is.null(document.querySelector(
          `.sidebar a[href="${pathname}#${slug}"]`,
        ))).false();
      }
      for (const link of document.querySelectorAll<HTMLAnchorElement>(
        'main article pre a.api-type[href^="/api/"]',
      )) {
        const url = new URL(link.href);
        if (url.pathname === pathname) {
          assert(ids.has(url.hash.slice(1))).true();
        }
      }
    }

    await tab.goto("/api/app");
    let document = tab.window.document;
    const config_signature = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes("function app<"))!;
    for (const href of [
      "/api/app#configinput",
      "/api/app#appfacade",
    ]) {
      assert(is.null(config_signature.querySelector(
        `a.api-type[href="${href}"]`,
      ))).false();
    }

    await tab.goto("/api/module");
    document = tab.window.document;
    const handle_signature = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes("type HandleHook ="))!;
    assert(is.null(handle_signature.querySelector(
      'a.api-type[href="/api/request#requestfacade"]',
    ))).false();

    for (const path of [
      "/api/app.md",
      "/api/module.md",
    ]) {
      const markdown = await tab.fetch(path);
      assert(markdown.status).equals(200);
      assert(await markdown.text()).includes("```ts api-types");
    }
    for (const old of ["config", "app-facade"]) {
      for (const suffix of ["", ".md"]) {
        const missing = await tab.fetch(`/api/${old}${suffix}`);
        assert(missing.status).equals(404);
      }
    }
    await tab.goto("/api");
    await tab.click('main article a[href="/api/app"]');
    assert(tab.pathname()).equals("/api/app");
    for (const [guide, href] of [
      ["/docs/configuration", "/api/app"],
      ["/docs/modules", "/api/module"],
      ["/docs/application", "/api/app"],
    ]) {
      const response = await tab.fetch(guide);
      assert(response.status).equals(200);
      assert(await response.text()).includes(`href="${href}"`);
    }
  });

test.case("Response API documents helpers and exported types", async assert => {
  await using tab = await browser.open();
  await tab.goto("/api/response");
  const { document } = tab.window;

  assert(document.title).equals("Primate — Response API");
  assert(document.querySelector('.sidebar a[href="/api/response"]')
    ?.getAttribute("aria-current"))
    .equals("page");
  const members = [
    ["response.text()", "response-text"],
    ["response.json()", "response-json"],
    ["response.binary()", "response-binary"],
    ["response.redirect()", "response-redirect"],
    ["RedirectTarget", "redirecttarget"],
    ["RedirectInit", "redirectinit"],
    ["response.view()", "response-view"],
    ["response.page()", "response-page"],
    ["ViewOptions", "viewoptions"],
    ["response.error()", "response-error"],
    ["response.abort()", "response-abort"],
    ["response.null()", "response-null"],
    ["response.defer()", "response-defer"],
    ["ResponseDeferred", "responsedeferred"],
    ["response.sse()", "response-sse"],
    ["SSESource", "ssesource"],
    ["response.ws()", "response-ws"],
    ["ResponseFunction", "responsefunction"],
    ["ServeApp", "serveapp"],
    ["Browser availability", "browser-availability"],
  ] as const;
  const ids = new Set(
    [...document.querySelectorAll<HTMLElement>("main article h2")]
      .map(heading => heading.id),
  );
  for (const [member, slug] of members) {
    assert(document.querySelector<HTMLElement>(`#${slug}`)
      ?.textContent.trim()).equals(member);
    assert(is.null(document.querySelector(
      `.sidebar a[href="/api/response#${slug}"]`,
    ))).false();
  }

  const response_function = [...document.querySelectorAll("main article pre")]
    .find(block => block.textContent.includes("type ResponseFunction<"))!;
  for (const href of [
    "/api/response#serveapp",
    "/api/request#requestfacade",
  ]) {
    assert(is.null(response_function.querySelector(
      `a.api-type[href="${href}"]`,
    ))).false();
  }
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    'main article pre a.api-type[href^="/api/response#"]',
  )) {
    assert(ids.has(new URL(link.href).hash.slice(1))).true();
  }
  const import_example = [...document.querySelectorAll("main article pre")]
    .find(block => block.textContent.includes(
      'import response from "primate/response"',
    ))!;
  assert([...import_example.querySelectorAll<HTMLAnchorElement>("a.api-type")]
    .map(link => link.getAttribute("href")))
    .equals(["#responsedeferred", "#responsefunction", "#serveapp"]);
  assert(is.null(document.querySelector(
    'main article a[href="/docs/responses"]',
  ))).false();

  const markdown = await tab.fetch("/api/response.md");
  assert(markdown.status).equals(200);
  assert(await markdown.text()).includes("## `response.redirect()`");
  const guide = await tab.fetch("/docs/responses");
  const guide_html = await guide.text();
  assert(guide.status).equals(200);
  assert(guide_html).includes('href="/api/response"');
  assert(guide_html.includes("ResponseLike reference")).false();
});

test.case("Session API documents configuration and request operations",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/api/session");
    const { document } = tab.window;

    assert(document.title).equals("Primate — Session API");
    assert(document.querySelector('.sidebar a[href="/api/session"]')
      ?.getAttribute("aria-current"))
      .equals("page");
    const members = [
      ["session()", "session"],
      ["SessionConfig", "sessionconfig"],
      ["config.cookie.httpOnly", "config-cookie-httponly"],
      ["config.cookie.maxAge", "config-cookie-maxage"],
      ["config.cookie.name", "config-cookie-name"],
      ["config.cookie.path", "config-cookie-path"],
      ["config.cookie.sameSite", "config-cookie-samesite"],
      ["config.cookie.secure", "config-cookie-secure"],
      ["config.store", "config-store"],
      ["SessionFacade", "sessionfacade"],
      ["session.id", "session-id"],
      ["session.exists", "session-exists"],
      ["session.create()", "session-create"],
      ["session.get()", "session-get"],
      ["session.try()", "session-try"],
      ["session.set()", "session-set"],
      ["session.destroy()", "session-destroy"],
      ["Browser availability", "browser-availability"],
    ] as const;
    const ids = new Set(
      [...document.querySelectorAll<HTMLElement>("main article h2")]
        .map(heading => heading.id),
    );
    for (const [member, slug] of members) {
      assert(document.querySelector<HTMLElement>(`#${slug}`)
        ?.textContent.trim()).equals(member);
      assert(is.null(document.querySelector(
        `.sidebar a[href="/api/session#${slug}"]`,
      ))).false();
    }
    const factory = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes("function session<"))!;
    for (const href of [
      "/api/session#sessionconfig",
      "/api/session#sessionfacade",
    ]) {
      assert(is.null(factory.querySelector(`a.api-type[href="${href}"]`)))
        .false();
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      'main article pre a.api-type[href^="/api/session#"]',
    )) {
      assert(ids.has(new URL(link.href).hash.slice(1))).true();
    }
    assert(is.null(document.querySelector(
      'main article a[href="/docs/sessions"]',
    ))).false();

    const markdown = await tab.fetch("/api/session.md");
    assert(markdown.status).equals(200);
    assert(await markdown.text()).includes("## `session.set()`");
    const guide = await tab.fetch("/docs/sessions");
    const guide_html = await guide.text();
    assert(guide.status).equals(200);
    assert(guide_html).includes('href="/api/session"');
    assert(guide_html.includes("SessionFacade reference")).false();
  });

test.case("I18N API documents catalogs and translator contracts",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/api/i18n");
    const { document } = tab.window;

    assert(document.title).equals("Primate — I18N API");
    assert(document.querySelector('.sidebar a[href="/api/i18n"]')
      ?.getAttribute("aria-current"))
      .equals("page");
    const members = [
      ["i18n.locale()", "i18n-locale"],
      ["LocaleCatalog", "localecatalog"],
      ["I18NConfig", "i18nconfig"],
      ["config.defaultLocale", "config-defaultlocale"],
      ["config.locales", "config-locales"],
      ["config.currency", "config-currency"],
      ["config.persist", "config-persist"],
      ["I18NTranslator", "i18ntranslator"],
      ["translator()", "translator"],
      ["TranslationArgs", "translationargs"],
      ["TranslationResult", "translationresult"],
      ["translator.defaultLocale", "translator-defaultlocale"],
      ["translator.locales", "translator-locales"],
      ["translator.catalogs", "translator-catalogs"],
      ["translator.currency", "translator-currency"],
      ["translator.locale.get()", "translator-locale-get"],
      ["translator.locale.set()", "translator-locale-set"],
      ["translator.restore()", "translator-restore"],
      ["RestoreState", "restorestate"],
      ["translator.with()", "translator-with"],
      ["Server and browser matrix", "server-and-browser-matrix"],
    ] as const;
    const ids = new Set(
      [...document.querySelectorAll<HTMLElement>("main article h2")]
        .map(heading => heading.id),
    );
    for (const [member, slug] of members) {
      assert(document.querySelector<HTMLElement>(`#${slug}`)
        ?.textContent.trim()).equals(member);
      assert(is.null(document.querySelector(
        `.sidebar a[href="/api/i18n#${slug}"]`,
      ))).false();
    }
    const restore = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes(
        "restore(state?: RestoreState): void",
      ))!;
    assert(is.null(restore.querySelector(
      'a.api-type[href="/api/i18n#restorestate"]',
    ))).false();
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      'main article pre a.api-type[href^="/api/i18n#"]',
    )) {
      assert(ids.has(new URL(link.href).hash.slice(1))).true();
    }
    assert(is.null(document.querySelector(
      'main article a[href="/docs/i18n"]',
    ))).false();
    assert(is.null(document.querySelector(
      'main article a[href="/api/app#input-i18n"]',
    ))).false();
    assert(is.null(document.querySelector(
      'main article a[href="/api/app#app-i18n"]',
    ))).false();

    const markdown = await tab.fetch("/api/i18n.md");
    assert(markdown.status).equals(200);
    assert(await markdown.text()).includes("## `translator.with()`");
    const guide = await tab.fetch("/docs/i18n");
    const guide_html = await guide.text();
    assert(guide.status).equals(200);
    assert(guide_html).includes('href="/api/i18n"');
    assert(guide_html.includes("t.loading")).false();
    assert(guide_html.includes("flat, dotted")).false();
  });

test.case("Navigate and Events APIs expose browser and channel contracts",
  async assert => {
    await using tab = await browser.open();
    const pages = [
      ["/api/navigate", "Primate — Navigate API", [
        ["navigate()", "navigate"],
        ["NavigationOptions", "navigationoptions"],
        ["options.replace", "options-replace"],
        ["options.shallow", "options-shallow"],
        ["options.state", "options-state"],
        ["navigate.refresh()", "navigate-refresh"],
        ["navigate.after()", "navigate-after"],
        ["NavigationListener", "navigationlistener"],
        ["NavigationEventDetail", "navigationeventdetail"],
        ["NavigationSource", "navigationsource"],
        ["navigate.state()", "navigate-state"],
        ["Error and fallback behavior", "error-and-fallback-behavior"],
      ]],
      ["/api/events", "Primate — Events API", [
        ["events.channel()", "events-channel"],
        ["EventChannel", "eventchannel"],
        ["channel.emit()", "channel-emit"],
        ["channel.subscribe()", "channel-subscribe"],
        ["Runtime scope", "runtime-scope"],
      ]],
    ] as const;

    for (const [pathname, title, members] of pages) {
      await tab.goto(pathname);
      const { document } = tab.window;
      assert(document.title).equals(title);
      assert(document.querySelector(`.sidebar a[href="${pathname}"]`)
        ?.getAttribute("aria-current"))
        .equals("page");
      const ids = new Set(
        [...document.querySelectorAll<HTMLElement>("main article h2")]
          .map(heading => heading.id),
      );
      for (const [member, slug] of members) {
        assert(document.querySelector<HTMLElement>(`#${slug}`)
          ?.textContent.trim()).equals(member);
        assert(is.null(document.querySelector(
          `.sidebar a[href="${pathname}#${slug}"]`,
        ))).false();
      }
      for (const link of document.querySelectorAll<HTMLAnchorElement>(
        `main article pre a.api-type[href^="${pathname}#"]`,
      )) {
        assert(ids.has(new URL(link.href).hash.slice(1))).true();
      }
    }

    await tab.goto("/api/navigate");
    let document = tab.window.document;
    const signature = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes("function navigate("))!;
    assert(is.null(signature.querySelector(
      'a.api-type[href="/api/navigate#navigationoptions"]',
    ))).false();
    const detail = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes(
        "type NavigationEventDetail =",
      ))!;
    assert(is.null(detail.querySelector(
      'a.api-type[href="/api/navigate#navigationsource"]',
    ))).false();
    assert(is.null(document.querySelector(
      'main article a[href="/docs/navigation"]',
    ))).false();

    await tab.goto("/api/events");
    document = tab.window.document;
    const channel = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes("channel<Key, Event>()"))!;
    assert(is.null(channel.querySelector(
      'a.api-type[href="/api/events#eventchannel"]',
    ))).false();
    assert(is.null(document.querySelector(
      'main article a[href="/docs/events"]',
    ))).false();

    for (const path of ["/api/navigate.md", "/api/events.md"]) {
      const markdown = await tab.fetch(path);
      assert(markdown.status).equals(200);
      assert(await markdown.text()).includes("```ts api-types");
    }
    for (const [guide, href] of [
      ["/docs/navigation", "/api/navigate"],
      ["/docs/events", "/api/events"],
    ]) {
      const response = await tab.fetch(guide);
      assert(response.status).equals(200);
      assert(await response.text()).includes(`href="${href}"`);
    }
  });

test.case("Test Application API exposes the public in-process harness",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/api/test");
    const { document } = tab.window;

    assert(document.title).equals("Primate — Test Application API");
    assert(document.querySelector('.sidebar a[href="/api/test"]')
      ?.getAttribute("aria-current"))
      .equals("page");
    const members = [
      ["test()", "test"],
      ["TestApp", "testapp"],
      ["app.request()", "app-request"],
      ["app.close()", "app-close"],
      ["app[Symbol.asyncDispose]()", "app-symbol-asyncdispose"],
      ["Lifecycle and isolation", "lifecycle-and-isolation"],
    ] as const;
    const ids = new Set(
      [...document.querySelectorAll<HTMLElement>("main article h2")]
        .map(heading => heading.id),
    );
    for (const [member, slug] of members) {
      assert(document.querySelector<HTMLElement>(`#${slug}`)
        ?.textContent.trim()).equals(member);
      assert(is.null(document.querySelector(
        `.sidebar a[href="/api/test#${slug}"]`,
      ))).false();
    }
    const factory = [...document.querySelectorAll("main article pre")]
      .find(block => block.textContent.includes(
        "function test(dirname: string)",
      ))!;
    assert(is.null(factory.querySelector(
      'a.api-type[href="/api/test#testapp"]',
    ))).false();
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      'main article pre a.api-type[href^="/api/test#"]',
    )) {
      assert(ids.has(new URL(link.href).hash.slice(1))).true();
    }
    const article = document.querySelector("main article")!.textContent;
    assert(article).includes("builds an application in testing mode");
    assert(article).includes("The test application returned by test()");
    assert(is.null(document.querySelector(
      'main article a[href="/docs/testing"]',
    ))).false();

    const markdown = await tab.fetch("/api/test.md");
    assert(markdown.status).equals(200);
    assert(await markdown.text()).includes("## `app.request()`");
    const guide = await tab.fetch("/docs/testing");
    const guide_html = await guide.text();
    assert(guide.status).equals(200);
    assert(guide_html).includes('href="/api/test"');
  });

test.case("update endpoint identifies release lines", async assert => {
  await using tab = await browser.open();
  for (const path of ["/update", "/update?from=0.44.0"]) {
    const invalid = await tab.fetch(path);
    assert(invalid.status).equals(400);
    assert(await invalid.json()).equals({
      error: "from must be a release line",
    });
  }

  const unknown = await tab.fetch("/update?from=0.43");
  assert(unknown.status).equals(404);
  assert(await unknown.json()).equals({ error: "unknown release line" });

  const current = await tab.fetch("/update?from=0.44");
  assert(current.status).equals(200);
  const body: unknown = await current.json();
  assert(is.dict(body)).true();
  if (!is.dict(body)) return;
  assert(body.current).equals("0.45");
  assert(body.to).equals("0.45");
  assert(is.array(body.todos)).true();
  if (!is.array(body.todos)) return;
  assert(body.todos.length > 0).true();
  assert(body.todos.every(todo => is.dict(todo)
    && is.array(todo.packages)
    && todo.packages.length > 0
    && todo.packages.every(pkg => is.string(pkg) && pkg.length > 0) === true
    && is.string(todo.todo) && todo.todo.trim().length > 0) === true)
    .true();

  const latest = await tab.fetch("/update?from=0.45");
  assert(latest.status).equals(200);
  const next: unknown = await latest.json();
  assert(is.dict(next)).true();
  if (!is.dict(next)) return;
  assert(next.current).equals("0.45");
  assert(next.to).equals("0.46");
  assert(is.array(next.todos) && next.todos.length > 0).true();
});

test.case("Building combines runtimes and targets before Testing",
  async assert => {
  await using tab = await browser.open();
  await tab.goto("/docs/building");
  const { document } = tab.window;
  const article = document.querySelector("main article")!;
  for (const text of ["Node", "Bun", "Deno", "Web target", "Native target",
    "Platform prerequisites", "Sidecars", "darwin-arm64", "darwin-x64",
    "MemoryDB", "JSONDB", "Oracle"]) {
    assert(article.textContent).includes(text);
  }
  for (const href of ["/docs/database#memorydb", "/docs/jsondb",
    "/docs/oracle"]) {
    assert(is.null(article.querySelector(`a[href="${href}"]`))).false();
  }
  const hrefs = [...document.querySelectorAll(".sidebar a")]
    .map(link => link.getAttribute("href"));
  assert(hrefs.indexOf("/docs/building") < hrefs.indexOf("/docs/testing"))
    .true();
  for (const old of ["/docs/platform", "/docs/target/web",
    "/docs/target/native"]) {
    assert(hrefs.includes(old)).false();
  }
  });

test.case("detail guides use flat docs URLs", async assert => {
  await using tab = await browser.open();
  await tab.goto("/docs/building");
  const { document } = tab.window;
  for (const section of ["frontend", "backend", "database"]) {
    assert(is.null(document.querySelector(
      `.sidebar a[href="/docs/${section}"]`,
    ))).false();
  }
  for (const name of ["navigation", "react", "go", "python",
    "mysql", "sqlite", "oracle"]) {
    assert(is.null(document.querySelector(
      `.sidebar a[href="/docs/${name}"]`,
    ))).false();
    const response = await tab.fetch(`/docs/${name}`);
    assert(response.status).equals(200);
  }
  assert((await tab.fetch("/docs/forms")).status).equals(200);
  assert(is.null(document.querySelector(
    '.sidebar a[href="/docs/pema/schemas"]',
  ))).false();
  for (const section of ["frontend", "backend", "database"]) {
    assert([...document.querySelectorAll(".sidebar a")].some(link =>
      link.getAttribute("href")?.startsWith(`/docs/${section}/`) === true))
      .false();
  }
});

test.case("Pema reference is complete and follows Databases", async assert => {
  await using tab = await browser.open();
  const pages = [
    "/docs/pema",
    "/docs/pema/schemas",
    "/docs/pema/strings",
    "/docs/pema/numbers",
    "/docs/pema/values",
    "/docs/pema/objects",
    "/docs/pema/collections",
    "/docs/pema/composition",
    "/docs/pema/errors",
    "/docs/pema/stores",
  ];
  let reference = "";

  for (const pathname of pages) {
    await tab.goto(pathname);
    assert(tab.pathname()).equals(pathname);
    assert(tab.get("main article h1").exists()).true();
    reference += tab.window.document.querySelector("main article")!.textContent;
  }

  await tab.goto("/docs/pema");
  const { document } = tab.window;
  const headings = [...document.querySelectorAll(".sidebar li.heading")]
    .map(element => element.textContent.trim());
  assert(headings.slice(-2)).equals(["Databases", "Pema"]);
  assert(is.null(document.querySelector(
    '.sidebar li.current a[href="/docs/pema"]',
  ))).false();

  for (const pathname of pages) {
    assert(is.null(document.querySelector(
      `.sidebar a[href="${pathname}"]`,
    ))).false();
  }

  const factories = [
    "p.array", "p.async", "p.bigint", "p.biguint", "p.blob", "p.boolean",
    "p.constructor", "p.date", "p.dict", "p.enum", "p.f32", "p.f64",
    "p.file", "p.function", "p.i8", "p.i16", "p.i32", "p.i64", "p.i128",
    "p.int", "p.is", "p.json", "p.literal", "p.null", "p.number",
    "p.object", "p.omit", "p.partial", "p.pure", "p.record", "p.string",
    "p.symbol", "p.tuple", "p.u8", "p.u16", "p.u32", "p.u64", "p.u128",
    "p.uint", "p.undefined", "p.union", "p.unknown", "p.url", "p.uuid",
    "p.error", "p.loose", "p.strict",
  ];
  for (const factory of factories) assert(reference).includes(factory);
  assert(reference).includes("pema/ParseError");
  assert(reference).includes("pema/StoreType");
  assert(reference).includes("p.date.now()");
  assert(reference).includes("1024 through 65535");
  assert(reference).includes("timestamp is NaN");

  assert(() => p.u16.port().parse(1000)).throws(ParseError);
  assert(p.u16.port().parse(1024)).equals(1024);
  const invalidDate = new Date(NaN);
  assert(p.date.parse(invalidDate) === invalidDate).true();
});

test.case("docs navigation adapts across responsive widths", async assert => {
  await using tab = await browser.open();
  const resize = (width: number) => {
    tab.resize(width);
  };

  resize(1200);
  await tab.goto("/docs/routing");
  const document = () => tab.window.document;
  const menu = () =>
    document().querySelector<HTMLButtonElement>("#docs-menu-button")!;
  const sidebar = () =>
    document().querySelector<HTMLElement>("#docs-navigation")!;
  const backdrop = () => document().querySelector<HTMLButtonElement>(
    "#docs-menu-backdrop",
  )!;

  const home = menu().nextElementSibling as Element | null;
  assert(home?.classList.contains("home")).true();
  assert(menu().getAttribute("aria-controls")).equals("docs-navigation");
  assert(menu().getAttribute("aria-expanded")).equals("false");

  for (const width of [1200, 1199, 429, 428, 390]) {
    resize(width);
    await tab.goto("/docs/routing");
    const article = document().querySelector<HTMLElement>("main article")!;
    const style = tab.window.getComputedStyle(article);
    assert(tab.window.getComputedStyle(menu()).display).equals("flex");
    assert(style.boxSizing).equals("border-box");
    assert(parseFloat(style.paddingLeft) > 0).true();
    assert(parseFloat(style.paddingRight) > 0).true();
    const table = tab.window.getComputedStyle(article.querySelector("table")!);
    assert(table.overflowX)
      .equals("auto");
    assert(tab.window.getComputedStyle(article.querySelector("pre")!).overflowX)
      .equals("auto");
    assert(document().documentElement.scrollWidth <= width).true();
  }

  resize(1201);
  await tab.goto("/docs/routing");
  assert(tab.window.getComputedStyle(menu()).display).equals("none");

  resize(390);
  await tab.goto("/docs/routing");

  if (!csr) return;

  menu().click();
  assert(menu().getAttribute("aria-expanded")).equals("true");
  assert(sidebar().dataset.open).equals("true");
  assert(sidebar().inert).false();
  assert(backdrop().hidden).false();
  assert(sidebar().contains(document().activeElement)).true();

  document().dispatchEvent(new tab.window.KeyboardEvent("keydown", {
    key: "Escape",
  }));
  assert(menu().getAttribute("aria-expanded")).equals("false");
  assert(sidebar().dataset.open).equals("false");
  assert(sidebar().inert).true();
  assert(backdrop().hidden).true();
  assert(document().activeElement === menu()).true();

  menu().click();
  backdrop().click();
  assert(sidebar().dataset.open).equals("false");
  assert(document().activeElement === menu()).true();

  menu().click();
  document().querySelector<HTMLButtonElement>(".docs-menu-close")!.click();
  assert(sidebar().dataset.open).equals("false");
  assert(document().activeElement === menu()).true();

  menu().click();
  await tab.click('.sidebar a[href="/docs/pema"]');
  await tab.waitfor(() => tab.pathname() === "/docs/pema");
  assert(document().querySelector(
    ".sidebar li.current a",
  )?.getAttribute("href"))
    .equals("/docs/pema");
  assert(document().querySelector<HTMLElement>(
    "#docs-navigation",
  )?.dataset.open)
    .equals("false");

  document().querySelector<HTMLButtonElement>("#docs-menu-button")!.click();
  resize(1201);
  assert(document().querySelector<HTMLElement>(
    "#docs-navigation",
  )?.dataset.open)
    .equals("false");

  await tab.goto("/");
  assert(document().querySelector("#docs-menu-button")).equals(null);
});

test.case("docs and API sidebars retain scroll across client navigation",
  async assert => {
    if (!csr) return;
    await using tab = await browser.open();
    const sidebar = () => tab.window.document.querySelector<HTMLElement>(
      "#docs-navigation",
    )!;

    for (const [start, next] of [
      ["/docs/routing", "/docs/pema"],
      ["/api/route", "/api/request"],
    ]) {
      await tab.goto(start);
      sidebar().scrollTop = 165;
      assert(sidebar().scrollTop).equals(165);
      sidebar().querySelector<HTMLAnchorElement>(`a[href="${next}"]`)!.click();
      await tab.waitfor(() => tab.pathname() === next);
      assert(sidebar().scrollTop).equals(165);
      await tab.back();
      await tab.waitfor(() => tab.pathname() === start);
      assert(sidebar().scrollTop).equals(165);
      await tab.forward();
      await tab.waitfor(() => tab.pathname() === next);
      assert(sidebar().scrollTop).equals(165);
    }

    await tab.goto("/docs/routing");
    sidebar().scrollTop = 190;
    sidebar().dispatchEvent(new tab.window.Event("scroll"));
    await tab.click('.navbar a[href="/api"]');
    await tab.waitfor(() => tab.pathname() === "/api");
    await tab.back();
    await tab.waitfor(() => tab.pathname() === "/docs/routing");
    assert(sidebar().scrollTop).equals(190);
  });

test.case("code example tabs expose and update their selected state",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/docs/quickstart");
    const example = tab.window.document.querySelector(".tabbed")!;
    const buttons = example.querySelectorAll<HTMLButtonElement>(
      ".captions button",
    );
    const panels = example.querySelectorAll(".tabs > div");

    assert(buttons.length).equals(3);
    assert(buttons[0].getAttribute("aria-pressed")).equals("true");
    assert(buttons[1].getAttribute("aria-pressed")).equals("false");

    if (!csr) return;

    buttons[1].click();
    assert(buttons[0].getAttribute("aria-pressed")).equals("false");
    assert(buttons[1].getAttribute("aria-pressed")).equals("true");
    assert(panels[0].classList.contains("hidden")).true();
    assert(panels[1].classList.contains("hidden")).false();
  });

test.case("the 0.43 post is listed, routable and syndicated", async assert => {
  await using tab = await browser.open();
  await tab.goto("/blog");
  assert(tab.get('a[href="/blog/primate-043"]').exists()).true();

  const post = await tab.fetch("/blog/primate-043");
  assert(post.status).equals(200);

  const feed = await tab.fetch("/blog.rss");
  assert(await feed.text()).includes(
    "Primate 0.43: diamond migrations, deferred navigation and direct SQL",
  );
});

test.case(
  "the 0.44 post is listed, routable and syndicated",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/blog");
    const href = "/blog/primate-044";
    assert(tab.get(`a[href="${href}"]`).exists()).true();

    const post = await tab.fetch(href);
    assert(post.status).equals(200);

    const feed = await tab.fetch("/blog.rss");
    const title = "Primate 0.44: guided upgrades, earlier route checks"
      + " and JSON dictionaries";
    assert(await feed.text()).includes(title);
  },
);

test.case("blog epochs preserve dates and newest-first order", async assert => {
  await using tab = await browser.open();
  await tab.goto("/blog");
  const { document } = tab.window;
  const entries = [...document.querySelectorAll<HTMLAnchorElement>(
    ".blog .entries .entry > a",
  )];
  const draft = entries.findIndex(entry =>
    entry.getAttribute("href") === "/blog/primate-045");
  const previous = entries.findIndex(entry =>
    entry.getAttribute("href") === "/blog/primate-044");
  assert(draft >= 0 && previous > draft).true();

  for (const [index, iso, date] of [
    [draft, "2026-11-12", "12 Nov 2026"],
    [previous, "2026-11-01", "01 Nov 2026"],
  ] as const) {
    const time = entries[index].querySelector("time");
    assert(time?.getAttribute("datetime")).equals(iso);
    assert(time?.textContent.trim()).equals(date);
    const post = await tab.fetch(entries[index].getAttribute("href")!);
    assert(post.status).equals(200);
    assert(await post.text()).includes(date);
  }
});

test.case("the 0.45 draft prioritizes its three main subjects",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/blog/primate-045");
    const { document } = tab.window;

    assert(document.querySelector("main article h1")?.textContent).equals(
      "Primate 0.45: SQL transactions, Kotlin backend and iOS apps",
    );
    const quickstart = document.querySelector<HTMLAnchorElement>(
      'main article .box a[href="/docs/quickstart"]',
    );
    assert(is.null(quickstart)).false();
    assert(quickstart?.closest(".box")?.textContent)
      .includes("If you're new to Primate");
    const headings = [...document.querySelectorAll("main article h2")]
      .map(heading => heading.textContent.trim());
    assert(headings.slice(0, 4)).equals([
      "SQL transactions",
      "Kotlin backend",
      "iOS apps",
      "Backend SDK updates",
    ]);

    for (const href of [
      "/api/store#sql-transactions",
      "/docs/kotlin",
      "/docs/building#ios-apps",
      "/docs/sessions#concurrent-requests",
    ]) {
      assert(is.null(document.querySelector(`a[href="${href}"]`))).false();
    }

    const sessions = [...document.querySelectorAll("main article .tabbed")]
      .find(element => element.textContent.includes("Session.create") === true);
    assert(is.null(sessions)).false();
    assert([...sessions!.querySelectorAll(".captions button")]
      .map(button => button.textContent.trim()))
      .equals(["TypeScript", "Go", "Kotlin", "Python", "Ruby"]);
    assert(sessions?.querySelectorAll("pre.shiki").length).equals(5);

    const paths = [...document.querySelectorAll("main article table tr")]
      .map(row => row.textContent.trim());
    for (const [source, path] of [
      ["Route.js", "/route"],
      ["ExtendedRoute.kt", "/extendedroute"],
      ["extended-route/Index.kt", "/extended-route"],
    ]) {
      assert(paths.some(row => row.includes(source) === true
        && row.includes(path) === true))
        .true();
    }
  });

test.case("transaction examples render as route handlers", async assert => {
  await using tab = await browser.open();

  for (const path of [
    "/blog/primate-045",
    "/docs/stores",
    "/api/store",
  ]) {
    await tab.goto(path);
    const examples = [...tab.window.document.querySelectorAll("pre")];
    const route_example = examples.find(example =>
      example.textContent.includes("routes/accounts/[id]/withdrawals.ts"));
    assert(is.undefined(route_example)).false();
    for (const text of [
      "route.with",
      "request.path.get",
      "amount_cents",
      "balance_cents",
      "Account.lock",
      "await tx.commit()",
      "status: 409",
      "status: 201",
    ]) {
      assert(route_example!.textContent).includes(text);
    }
  }
});

test.case("published security post preserves credit and lockfile guidance",
  async assert => {
    await using tab = await browser.open();
    const post = await tab.fetch("/blog/primate-0451");
    assert(post.status).equals(200);
    await tab.goto("/blog/primate-0451");
    assert(tab.get('a[href="https://github.com/theskillwithin"]').exists())
      .true();
    const text = tab.get("main article").text() ?? "";
    assert(text).includes("Update dependencies and lockfiles");
    assert(text).includes("application/octet-stream");
    assert(text).includes("flog upgrade");
    const changelog = await tab.fetch("/api/changelog.md");
    assert(await changelog.text()).includes("/blog/primate-0451");
  });

test.case("missing blog posts remain unroutable", async assert => {
  await using tab = await browser.open();
  const post = await tab.fetch("/blog/missing-post");
  assert(post.status).equals(404);
});

test.case("website route groups load once on demand", async assert => {
  if (!csr) return;

  const sections = ["blog", "docs", "guides"] as const;
  const files = await browser.client_files();
  assert(files.every(file => file.path.startsWith("/"))).true();
  const groupEntries = Object.fromEntries(sections.map(section => {
    const entry = files.find(file => file.path.startsWith("/group-")
      && file.path.endsWith(".js")
      && file.text.includes(`routes/(${section})/`));
    if (is.undefined(entry)) throw new Error(`Missing ${section} group entry`);
    return [section, entry];
  })) as Record<typeof sections[number], typeof files[number]>;
  const entries = Object.fromEntries(sections.map(section =>
    [section, groupEntries[section].path])) as Record<
      typeof sections[number],
      string
    >;
  const shared = files.filter(file => file.path.startsWith("/chunk-")
    && file.path.endsWith(".js"));
  assert(shared.some(chunk => sections.filter(section =>
    groupEntries[section].text.includes(chunk.path)).length > 1)).true();

  await using tab = await browser.open();
  await tab.goto("/");
  const { document } = tab.window;
  const preloads = [...document.querySelectorAll<HTMLLinkElement>(
    'link[rel="modulepreload"]',
  )];
  assert(preloads.length > 0).true();
  assert(preloads.every(link =>
    new URL(link.href).pathname.startsWith("/chunk-"))).true();
  assert([...document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )].some(link => new URL(link.href).pathname.startsWith("/group-")
    && link.media !== "not all")).false();
  const shared_styles = new Map([...document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )].map(link => [new URL(link.href).pathname, link]));
  const scripts = () => [...document.querySelectorAll("script[src]")]
    .map(script => new URL((script as HTMLScriptElement).src).pathname);

  for (const entry of Object.values(entries)) {
    assert(scripts().includes(entry)).false();
  }

  const loaded: string[] = [];
  const append = document.head.append.bind(document.head);
  document.head.append = ((...nodes: Parameters<typeof append>) => {
    loaded.push(...nodes.flatMap(node => {
      const script = node as unknown as { src?: string; tagName?: string };
      return script.tagName === "SCRIPT" && is.defined(script.src)
        ? [new URL(script.src).pathname]
        : [];
    }));
    append(...nodes);
  }) as typeof append;
  const loads = (section: typeof sections[number]) =>
    loaded.filter(path => path === entries[section]).length;

  await tab.click('a[href="/docs"]');
  await tab.waitfor(() => tab.pathname() === "/docs");
  assert(loads("docs")).equals(1);
  assert(loads("guides")).equals(0);
  assert(loads("blog")).equals(0);
  assert([...document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )].some(link => new URL(link.href).pathname.startsWith("/group-"))).true();
  for (const link of document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )) {
    const pathname = new URL(link.href).pathname;
    if (shared_styles.has(pathname)) {
      assert(link === shared_styles.get(pathname)).true();
    }
  }
  const docs_style = [...document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )].find(link => new URL(link.href).pathname.startsWith("/group-")
    && link.media !== "not all")!;

  await tab.click('a[href="/docs/routing"]');
  await tab.waitfor(() => tab.pathname() === "/docs/routing");
  assert(loads("docs")).equals(1);

  await tab.click('a[href="/guides"]');
  await tab.waitfor(() => tab.pathname() === "/guides");
  assert(loads("docs")).equals(1);
  assert(loads("guides")).equals(1);
  assert(loads("blog")).equals(0);
  assert(docs_style.isConnected).true();
  assert(docs_style.media).equals("not all");

  await tab.click('a[href="/blog"]');
  await tab.waitfor(() => tab.pathname() === "/blog");
  assert(loads("docs")).equals(1);
  assert(loads("guides")).equals(1);
  assert(loads("blog")).equals(1);

  await tab.click('a[href="/docs"]');
  await tab.waitfor(() => tab.pathname() === "/docs");
  assert([...document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )].find(link => link === docs_style)?.media).equals("");

  await using direct = await browser.open();
  for (const section of sections) {
    await direct.goto(`/${section}`);
    const directScripts = [
      ...direct.window.document.querySelectorAll("script[src]"),
    ]
      .map(script => new URL((script as HTMLScriptElement).src).pathname);
    for (const candidate of sections) {
      assert(directScripts.includes(entries[candidate]))
        .equals(candidate === section);
    }
  }
});
