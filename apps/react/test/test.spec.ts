import test from "@primate/test";
import env from "@rcompat/env";
import is from "@rcompat/is";

const browser = test.frontend(import.meta.dirname);
const csr = env.try("CSR") !== "0";

test.frontend.imports(browser);
test.frontend.head(browser);

test.case("Head keeps metadata payloads as values", async assert => {
  await using tab = await browser.open();
  await tab.goto("/head-unsafe");

  const document = tab.window.document;
  const meta = document.querySelector("meta[name=\"unsafe-description\"]");
  const attribute = `hello" onload="globalThis.__head_injected__ = true">`
    + `<script id="attribute-injection">
  globalThis.__head_injected__ = true;
</script><meta content="`;
  const title = `hello</title><script id="title-injection">
  globalThis.__head_injected__ = true;
</script><title>`;

  assert(meta?.getAttribute("content")).equals(attribute);
  assert(meta?.hasAttribute("onload")).false();
  assert(document.title).equals(title);
  assert(document.querySelectorAll("title").length).equals(1);
  assert(document.querySelectorAll(
    "meta[name=\"unsafe-description\"]",
  ).length)
    .equals(1);
  assert(document.querySelector("#attribute-injection")).equals(null);
  assert(document.querySelector("#title-injection")).equals(null);
  const window = tab.window as typeof tab.window & {
    __head_injected__?: boolean;
  };
  assert(window.__head_injected__).equals(undefined);
});

test.case("client route sends a validated query", async _assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/pathname");
  await tab.click("#route-query");
  await tab.waitfor(() =>
    tab.get("#route-query-result").text() === "created at",
  );
});

test.case("route query schema rejects a missing value", async assert => {
  await using tab = await browser.open();
  assert(await tab.status("/route-client/query")).equals(400);
});

test.case("route query rejects case-variant collisions", async assert => {
  await using tab = await browser.open();
  const path = "/route-client/query?sortBy=date&sortby=name";
  assert(await tab.status(path)).equals(400);
});

test.case("route query lookup remains case insensitive", async assert => {
  await using tab = await browser.open();
  const result = await tab.json("/route-client/query?sortby=date");
  assert(result).equals({ sortBy: "date" });
});

test.case("shallow navigation preserves the mounted view", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/pathname");
  const window = tab.window;
  const input = window.document.querySelector(
    "#local-state",
  ) as HTMLInputElement;
  input.value = "preserved";
  input.focus();
  let scrolls = 0;
  let requests = 0;
  const fetch = window.fetch.bind(window);
  window.scrollTo = () => { scrolls++; };
  window.fetch = (resource, init) => {
    requests++;
    return fetch(resource, init);
  };

  await tab.click("#shallow-navigate");
  await tab.waitfor(() => tab.get("#query").text() === "a");

  assert(window.location.search).equals("?filter=a");
  assert(input.value).equals("preserved");
  assert(window.document.activeElement.id).equals("local-state");
  assert(requests).equals(0);
  assert(scrolls).equals(0);
});

test.case("shallow history updates the request store", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/pathname");
  await tab.click("#shallow-navigate");
  await tab.click("#shallow-b");

  await tab.back();
  await tab.waitfor(() => tab.get("#query").text() === "a");
  assert(tab.window.location.search).equals("?filter=a");

  await tab.forward();
  await tab.waitfor(() => tab.get("#query").text() === "b");
  assert(tab.window.location.search).equals("?filter=b");

  await tab.click("#shallow-replace");
  await tab.waitfor(() => tab.get("#query").text() === "c");
  await tab.back();
  await tab.waitfor(() => tab.get("#query").text() === "a");
});

test.case("navigation state follows its history entry", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/pathname");
  const events: Array<{ source: string; state: unknown; url: string }> = [];
  tab.window.addEventListener("primate:navigation-end", event => {
    events.push((event as CustomEvent).detail);
  });

  await tab.click("#state-navigate");
  await tab.waitfor(() => tab.pathname() === "/pathnamed");
  const expected = {
    "$$primate_navigation$$": "application value",
    filters: ["open", "mine"],
    returnTo: "/pathname",
  };
  assert(tab.window.location.search).equals("");
  assert(tab.get("#navigation-state").json()).equals(expected);
  assert(JSON.stringify(tab.window.history.state).includes(
    "application value",
  )).false();
  assert(events.at(-1)).equals({
    source: "navigate",
    state: expected,
    url: `${tab.window.location.origin}/pathnamed`,
  });

  await using direct = await browser.open();
  await direct.goto("/pathnamed");
  assert(direct.get("#navigation-state").text()).equals("");

  await tab.back();
  await tab.waitfor(() => tab.pathname() === "/pathname");
  assert(tab.get("#navigation-state").text()).equals("");

  await tab.forward();
  await tab.waitfor(() => tab.pathname() === "/pathnamed");
  assert(tab.get("#navigation-state").json()).equals(expected);
  assert(events.at(-1)?.source).equals("history");
  assert(events.at(-1)?.state).equals(expected);

  await tab.goto("/pathnamed");
  assert(tab.get("#navigation-state").text()).equals("");
});

test.case("replace navigation replaces the entry state", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  await tab.click("#pathname");
  await tab.waitfor(() => tab.pathname() === "/pathname");
  await tab.click("#replace-state");
  await tab.waitfor(() => tab.window.location.search === "?from=replace");

  assert(tab.get("#navigation-state").json()).equals({
    returnTo: "/pathname",
  });
  await tab.back();
  await tab.waitfor(() => tab.pathname() === "/");

  await tab.forward();
  await tab.waitfor(() => tab.window.location.search === "?from=replace");
  assert(tab.get("#navigation-state").json()).equals({
    returnTo: "/pathname",
  });
});

test.case("navigation state cannot cross client partitions", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/bundle-public");
  const states: unknown[] = [];
  tab.window.addEventListener("primate:navigation-end", event => {
    states.push((event as CustomEvent).detail.state);
  });
  await tab.click("#bundle-cross-state");
  await tab.waitfor(() => states.length === 1);
  assert(tab.pathname()).equals("/bundle-protected");
  assert(tab.get("#navigation-state").text()).equals("");
  assert(states[0]).equals(undefined);

  await tab.back();
  await tab.waitfor(() => states.length === 2);
  assert(tab.pathname()).equals("/bundle-public");
  assert(tab.get("#navigation-state").text()).equals("");
  assert(states[1]).equals(undefined);

  await tab.forward();
  await tab.waitfor(() => states.length === 3);
  assert(tab.pathname()).equals("/bundle-protected");
  assert(tab.get("#navigation-state").text()).equals("");
  assert(states[2]).equals(undefined);

  await using replace = await browser.open();
  await replace.goto("/bundle-public");
  await replace.click("#bundle-cross-replace-state");
  await replace.waitfor(() => replace.pathname() === "/bundle-protected");
  assert(replace.get("#navigation-state").text()).equals("");
});

test.case("invalid and failed navigation state does not leak", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/pathname");
  const window = tab.window;
  const fetch = window.fetch.bind(window);
  window.fetch = (input, init) => input.toString().includes("failed=1")
    ? Promise.resolve(Response.json({}, {
      headers: { "Primate-Response": "view" },
      status: 500,
    }))
    : fetch(input, init);
  await tab.click("#failed-state");
  await tab.waitfor(() => tab.get("#state-result").text() === "undefined");
  assert(tab.pathname()).equals("/pathname");
  assert(tab.get("#navigation-state").text()).equals("");

  await tab.click("#invalid-state");
  await tab.waitfor(() => tab.get("#state-result").text() === "rejected");
  assert(tab.pathname()).equals("/pathname");
  assert(tab.get("#navigation-state").text()).equals("");
});

test.case("new navigation suppresses a stale response", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/pathname");
  const window = tab.window;
  const fetch = window.fetch.bind(window);
  let release: (() => void) | undefined;
  window.fetch = (input, init) => {
    if (!input.toString().includes("slow=1")) return fetch(input, init);
    return new Promise<Response>((resolve, reject) => {
      release = () => {
        // This fixture tests stale-response suppression, not native abort.
        fetch(input, { ...init, signal: undefined }).then(resolve, reject);
      };
    });
  };

  await tab.click("#slow-navigate");
  await tab.waitfor(() => is.defined(release));
  await tab.click("#public-navigate");
  await tab.waitfor(() =>
    window.location.search === "?from=navigate",
  );
  release!();
  await new Promise(resolve => setTimeout(resolve, 50));

  assert(window.location.pathname).equals("/pathnamed");
  assert(window.location.search).equals("?from=navigate");
  assert(tab.get("#navigation-state").text()).equals("");
});

for (const [name, hash, expected] of [
  ["encoded", "a%2Fb.txt", "a/b.txt"],
  ["missing", "missing", undefined],
  ["malformed", "%ZZ", undefined],
] as const) {
  test.case(`${name} hash is safe on the current page`, async assert => {
    if (!csr) return;

    await using tab = await browser.open();
    await tab.goto("/");
    const window = tab.window;
    let scrolled: string | undefined;
    window.HTMLElement.prototype.scrollIntoView = function () {
      scrolled = this.id;
    };

    await tab.click(`#${name}-hash`);
    await tab.waitfor(() => window.location.hash === `#${hash}`);

    assert(window.location.hash).equals(`#${hash}`);
    assert(scrolled).equals(expected);
  });
}

test.case("native hash change is safe without client history", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  window.sessionStorage.removeItem("$$primate$$");
  let error: unknown;
  window.addEventListener("error", event => {
    error = event.error;
    event.preventDefault();
  });

  window.location.hash = "#a%2Fb.txt";
  await tab.waitfor(() => window.location.hash === "#a%2Fb.txt");
  window.history.back();
  await tab.waitfor(() => window.location.hash === "");

  assert(error).equals(undefined);
});

test.case("missing hash completes routed navigation", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  let updates = 0;
  window.addEventListener("primate:navigation-end", () => updates++);

  await tab.click("#route-missing-hash");
  await tab.waitfor(() => updates === 1);

  assert(tab.pathname()).equals("/hash");
  assert(window.location.hash).equals("#missing");
});

test.case("top hash scrolls to the document start", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  let scrolled = false;
  window.scrollTo = () => scrolled = true;

  await tab.click("#top-hash");
  await tab.waitfor(() => window.location.hash === "#top");

  assert(scrolled).true();
});

test.case("forward restores a hash in a scroll pane", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  const pane = window.document.querySelector("#hash-scroll")!;
  // Happy DOM has no layout engine; emulate scrollIntoView's pane effect.
  window.HTMLElement.prototype.scrollIntoView = function () {
    if (this.id === "b") pane.scrollTop = 100;
    if (this.id === "c") pane.scrollTop = 200;
  };

  await tab.click("#hash-b");
  assert(pane.scrollTop).equals(100);
  await tab.click("#hash-c");
  assert(pane.scrollTop).equals(200);

  await tab.back();
  await tab.waitfor(() => window.location.hash === "#b");
  assert(pane.scrollTop).equals(100);

  await tab.forward();
  await tab.waitfor(() => window.location.hash === "#c");
  assert(pane.scrollTop).equals(200);
});

test.case("forward restores the destination window hash", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/");
  const window = tab.window;
  let scrolled: string | undefined;
  window.HTMLElement.prototype.scrollIntoView = function () {
    scrolled = this.id;
  };

  await tab.click("#window-hash-b");
  assert(scrolled).equals("window-b");
  await tab.click("#window-hash-c");
  assert(scrolled).equals("window-c");

  await tab.back();
  await tab.waitfor(() => window.location.hash === "#window-b");
  assert(scrolled).equals("window-b");

  await tab.forward();
  await tab.waitfor(() => window.location.hash === "#window-c");
  assert(scrolled).equals("window-c");
});

test.case("same-path redirect restores both directions", async assert => {
  if (!csr) return;

  await using tab = await browser.open();
  await tab.goto("/same-path-history");
  assert(tab.get("#same-path-value").text()).equals("A");

  await tab.click("button");
  await tab.waitfor(() => tab.get("#same-path-value").text() === "B");

  await tab.back();
  await tab.waitfor(() => tab.get("#same-path-value").text() === "A");

  await tab.forward();
  await tab.waitfor(() => tab.get("#same-path-value").text() === "B");
});
