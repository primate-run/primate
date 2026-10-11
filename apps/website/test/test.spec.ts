import test from "@primate/test";
import env from "@rcompat/env";
import is from "@rcompat/is";
import p from "pema";
import ParseError from "pema/ParseError";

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

  await tab.click('a[href="/docs"]');
  await tab.waitfor(() => document.title === "Primate — What is Primate?");
  assert(tab.pathname()).equals("/docs");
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
  assert(await feed.text()).includes("<title>Primate Blog</title>");
});

test.case("Pema reference is complete and follows Platforms", async assert => {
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
  assert(headings.slice(-2)).equals(["Platforms", "Pema"]);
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
  assert(reference).includes("1024 through 65535");
  assert(reference).includes("timestamp is NaN");

  assert(() => p.u16.port().parse(1000)).throws(ParseError);
  assert(p.u16.port().parse(1024)).equals(1024);
  const invalidDate = new Date(NaN);
  assert(p.date.parse(invalidDate) === invalidDate).true();
});

test.case("website route groups load once on demand", async assert => {
  if (!csr) return;

  const sections = ["blog", "docs", "guides"] as const;
  const files = await browser.clientFiles();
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
