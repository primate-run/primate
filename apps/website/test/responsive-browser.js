/* global WebSocket, console, fetch, process, setTimeout */

import build from "@primate/core/build";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import assert from "node:assert/strict";
import child_process from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";

const chromium = process.env.CHROMIUM ?? "chromium";
const profile = await fs.mkdtemp("/tmp/opencode/primate-chromium-");
const root = await runtime.projectRoot(import.meta.dirname);
const application = await build(root, { mode: "production" });
const server = await application.serve();
const publicUrl = server.url.replace("0.0.0.0", "localhost");

function availablePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      listener.close(() => resolve(address.port));
    });
  });
}

async function endpoint(port) {
  const url = `http://127.0.0.1:${port}/json/version`;

  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    } catch {
      // Chromium is still starting.
    }

    await new Promise(resolve => setTimeout(resolve, 50));
  }

  throw new Error("Timed out waiting for Chromium");
}

function client(socket) {
  let id = 0;
  const pending = new Map();
  const events = new Map();
  const subscriptions = new Map();

  socket.addEventListener("message", message => {
    const payload = JSON.parse(message.data);

    if (is.defined(payload.id)) {
      const request = pending.get(payload.id);
      pending.delete(payload.id);
      if (is.defined(payload.error)) {
        request.reject(new Error(payload.error.message));
      }
      else request.resolve(payload.result);
      return;
    }

    const listeners = events.get(payload.method) ?? [];
    events.delete(payload.method);
    for (const resolve of listeners) resolve(payload.params);
    for (const notify of subscriptions.get(payload.method) ?? []) {
      notify(payload.params);
    }
  });

  function command(method, params = {}) {
    id++;
    socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      pending.set(id, { reject, resolve });
    });
  }

  function event(method) {
    return new Promise(resolve => {
      events.set(method, [...(events.get(method) ?? []), resolve]);
    });
  }

  function subscribe(method, notify) {
    subscriptions.set(method, [
      ...(subscriptions.get(method) ?? []),
      notify,
    ]);
  }

  return { command, event, subscribe };
}

let browser;
let socket;

try {
  const port = await availablePort();
  browser = child_process.spawn(chromium, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: "ignore" });

  const version = await endpoint(port);
  const targetResponse = await fetch(
    `http://127.0.0.1:${port}/json/new?about:blank`,
    { method: "PUT" },
  );
  const target = await targetResponse.json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  const cdp = client(socket);
  await cdp.command("Network.enable");
  await cdp.command("Page.enable");
  await cdp.command("Runtime.enable");
  const exceptions = [];
  cdp.subscribe("Runtime.exceptionThrown", event => {
    const details = event.exceptionDetails;
    exceptions.push(details.exception?.description ?? [
      details.text,
      details.url,
      details.lineNumber,
    ].join(" "));
  });

  async function evaluate(expression) {
    const response = await cdp.command("Runtime.evaluate", {
      awaitPromise: true,
      expression,
      returnByValue: true,
    });
    if (is.defined(response.exceptionDetails)) {
      throw new Error(response.exceptionDetails.text);
    }
    return response.result.value;
  }

  async function load(width, delay = 250, pathname = "/docs/routing") {
    await cdp.command("Emulation.setDeviceMetricsOverride", {
      deviceScaleFactor: 1,
      height: 800,
      mobile: false,
      width,
    });
    const loaded = cdp.event("Page.loadEventFired");
    await cdp.command("Page.navigate", {
      url: `${publicUrl}${pathname}`,
    });
    await loaded;
    await evaluate(`new Promise(resolve => setTimeout(resolve, ${delay}))`);
  }

  async function click(selector) {
    const point = await evaluate(`(() => {
      const rect = document.querySelector(${JSON.stringify(selector)})
        .getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await cdp.command("Input.dispatchMouseEvent", {
      button: "left",
      clickCount: 1,
      type: "mousePressed",
      ...point,
    });
    await cdp.command("Input.dispatchMouseEvent", {
      button: "left",
      clickCount: 1,
      type: "mouseReleased",
      ...point,
    });
    return point;
  }

  async function theme() {
    return evaluate(`(() => ({
      cookie: document.cookie,
      dark: document.documentElement.classList.contains("dark"),
      darkIcon: getComputedStyle(
        document.querySelector(".theme-icon-dark")
      ).display,
      light: document.documentElement.classList.contains("light"),
      lightIcon: getComputedStyle(
        document.querySelector(".theme-icon-light")
      ).display,
      name: window.colorscheme.name,
    }))()`);
  }

  async function prefer(colorScheme) {
    await cdp.command("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: colorScheme }],
    });
  }

  await cdp.command("Network.clearBrowserCookies");
  await prefer("dark");
  await load(1201, 1000);
  assert.deepEqual(await theme(), {
    cookie: "color-scheme=dark",
    dark: true,
    darkIcon: "inline",
    light: false,
    lightIcon: "none",
    name: "dark",
  });

  await evaluate(`document.cookie = "color-scheme=; path=/"`);
  await load(1201, 1000);
  assert.deepEqual(await theme(), {
    cookie: "color-scheme=dark",
    dark: true,
    darkIcon: "inline",
    light: false,
    lightIcon: "none",
    name: "dark",
  });

  await evaluate(`document.cookie = "color-scheme=invalid; path=/"`);
  await load(1201, 1000);
  assert.deepEqual(await theme(), {
    cookie: "color-scheme=dark",
    dark: true,
    darkIcon: "inline",
    light: false,
    lightIcon: "none",
    name: "dark",
  });

  await evaluate(`document.cookie = "color-scheme=light; path=/"`);
  await load(1201, 1000);
  assert.deepEqual(await theme(), {
    cookie: "color-scheme=light",
    dark: false,
    darkIcon: "none",
    light: true,
    lightIcon: "inline",
    name: "light",
  });

  await click(".theme-toggle");
  assert.deepEqual(await theme(), {
    cookie: "color-scheme=dark",
    dark: true,
    darkIcon: "inline",
    light: false,
    lightIcon: "none",
    name: "dark",
  });
  await click(".navbar a[href=\"/docs\"]");
  await evaluate("new Promise(resolve => setTimeout(resolve, 500))");
  assert.equal(await evaluate("location.pathname"), "/docs");
  assert.equal((await theme()).name, "dark");
  await load(1201, 1000);
  assert.equal((await theme()).name, "dark");

  await cdp.command("Network.clearBrowserCookies");
  await prefer("light");
  await load(1201, 1000);
  assert.deepEqual(await theme(), {
    cookie: "color-scheme=light",
    dark: false,
    darkIcon: "none",
    light: true,
    lightIcon: "inline",
    name: "light",
  });

  for (const width of [429, 428, 390]) {
    await load(width);
    const layout = await evaluate(`(() => {
      const article = document.querySelector("main article");
      const filename = document.querySelector(".tabbed .filenames");
      const articleRect = article.getBoundingClientRect();
      const filenameRect = filename.getBoundingClientRect();
      const articleStyle = getComputedStyle(article);
      return {
        articleLeft: articleRect.left,
        articleRight: articleRect.right,
        filenameRight: filenameRect.right,
        overflow: getComputedStyle(filename).overflowX,
        paddingLeft: parseFloat(articleStyle.paddingLeft),
        paddingRight: parseFloat(articleStyle.paddingRight),
        pageWidth: Math.max(
          document.body.scrollWidth,
          document.documentElement.scrollWidth,
        ),
        viewport: innerWidth,
      };
    })()`);

    assert.equal(layout.viewport, width);
    assert.ok(layout.articleLeft >= 0, JSON.stringify(layout));
    assert.ok(layout.articleRight <= width, JSON.stringify(layout));
    assert.ok(layout.paddingLeft > 0, JSON.stringify(layout));
    assert.ok(layout.paddingRight > 0, JSON.stringify(layout));
    assert.ok(layout.filenameRight <= width, JSON.stringify(layout));
    assert.equal(layout.overflow, "auto");
    assert.ok(layout.pageWidth <= width, JSON.stringify(layout));
  }

  for (const width of [390, 1200]) {
    await load(width, 1000);
    const alignment = await evaluate(`(() => {
      const button = document.querySelector("#docs-menu-button")
        .getBoundingClientRect();
      const logo = document.querySelector("header .home img")
        .getBoundingClientRect();
      const center = rect => rect.top + rect.height / 2;
      return {
        button: center(button),
        difference: Math.abs(center(button) - center(logo)),
        logo: center(logo),
      };
    })()`);
    assert.ok(alignment.difference <= 0.5, JSON.stringify(alignment));

    const point = await click("#docs-menu-button");
    const focus = await evaluate(`new Promise(resolve => {
      setTimeout(() => resolve({
        expanded: document.querySelector("#docs-menu-button")
          .getAttribute("aria-expanded"),
        inside: document.querySelector("#docs-navigation")
          .contains(document.activeElement),
        point: ${JSON.stringify(point)},
        scripts: [...document.scripts].map(script => script.src),
        target: document.elementFromPoint(${point.x}, ${point.y})?.outerHTML,
      }), 300);
    })`);
    assert.equal(focus.expanded, "true", JSON.stringify({ exceptions, focus }));
    assert.equal(focus.inside, true, JSON.stringify(focus));
  }

  await cdp.command("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await load(390, 1000);
  await click("#docs-menu-button");
  const reducedMotionFocus = await evaluate(`new Promise(resolve => {
    requestAnimationFrame(() => resolve(
      document.querySelector("#docs-navigation")
        .contains(document.activeElement)
    ));
  })`);
  assert.equal(reducedMotionFocus, true);

  console.log(`Chromium ${version.Browser}: responsive layout passed`);
} finally {
  socket?.close();
  if (is.defined(browser) && is.null(browser.exitCode)) {
    const exited = new Promise(resolve => browser.once("exit", resolve));
    browser.kill("SIGTERM");
    await exited;
  }
  server.stop();
  await fs.rm(profile, {
    force: true,
    maxRetries: 5,
    recursive: true,
    retryDelay: 100,
  }).catch(() => {});
}
