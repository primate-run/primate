import build from "@primate/core/build";
import runtime from "@rcompat/runtime";
import type { JSONValue } from "@rcompat/type";
import type { Element } from "happy-dom";
import { Browser } from "happy-dom";
import is from "@rcompat/is";

function Selector(element: Element | null) {
  return {
    get() {
      if (is.null(element)) throw new Error("missing element");
      return element;
    },
    text() {
      if (is.null(element)) return undefined;
      return element.textContent.trim();
    },
    html() {
      if (is.null(element)) return undefined;
      return element.innerHTML.trim();
    },
    json(): JSONValue | undefined {
      if (is.null(element)) return undefined;
      return JSON.parse(element.textContent.trim());
    },
    exists() {
      return !is.null(element);
    },
    hasAttribute(a: string) {
      if (is.null(element)) return undefined;
      return element.hasAttribute(a);
    },
    attribute(name: string) {
      if (is.null(element)) throw new Error("missing element");
      const attribute = element.getAttribute(name);
      if (is.null(attribute)) throw new Error(`missing attribute ${name}`);
      return attribute;
    },
  };
}

export default function setup(dirname: string) {
  const ready = (async () => {
    const root = await runtime.projectRoot(dirname);
    const build_app = await build(root, { mode: "production" });
    const app = await build_app.serve();
    const browser = new Browser({
      settings: {
        enableJavaScriptEvaluation: true,
        suppressInsecureJavaScriptEnvironmentWarning: true,
      },
    });

    return { server: app, browser, root };
  })();
  async function close() {
    const { server, browser } = await ready;
    await browser.close();
    server.stop();
  }

  return {
    async client_files() {
      const { root } = await ready;
      const directory = root.join("build/client");
      const files = await directory.files({ recursive: true });
      return Promise.all(files.map(async file => ({
        path: `/${file.relativeTo(directory).replaceAll("\\", "/")}`,
        text: await file.text(),
      })));
    },
    async open() {
      const { server, browser } = await ready;
      const page = browser.newPage();

      async function polyfill() {
        const browser_window = page.mainFrame.window as
          typeof page.mainFrame.window & {
            structuredClone?: typeof globalThis.structuredClone;
          };
        if (is.undefined(browser_window.structuredClone)) {
          browser_window.structuredClone = globalThis.structuredClone;
        }
        await page.evaluate(`
          if (typeof MessageChannel === "undefined") {
            globalThis.MessageChannel = class {
              constructor() {
                let h;
                this.port1 = { set onmessage(fn) { h = fn; } };
                this.port2 = {
                  postMessage() {
                    Promise.resolve().then(() => h?.({data:0}));
                  },
                };
              }
            };
          }
        `);
      }

      function basefetch(url: string, options?: RequestInit) {
        return globalThis.fetch(`${server.url}${url}`, options ?? {});
      }

      return {
        async goto(url: string) {
          await page.goto(`${server.url}${url}`);
          await page.waitUntilComplete();
          await polyfill();
        },
        get(selector: string) {
          return Selector(page.mainFrame.document.querySelector(selector));
        },
        async set(selector: string, value: string) {
          const el = page.mainFrame.document.querySelector(selector) as any;
          if (is.null(el)) return;
          el.value = value;
          el.dispatchEvent(new page.mainFrame.window.Event("input", {
            bubbles: true,
          }));
          el.dispatchEvent(new page.mainFrame.window.Event("change", {
            bubbles: true,
          }));
        },
        async fetch(url: string, options?: RequestInit) {
          return basefetch(url, options);
        },
        async json(url: string) {
          return basefetch(url).then(r => r.json());
        },
        async text(url: string, options?: RequestInit) {
          return basefetch(url, options).then(r => r.text());
        },
        async status(url: string) {
          return (await basefetch(url)).status;
        },
        async click(selector: string) {
          (page.mainFrame.document.querySelector(selector) as any)?.click();
          await page.mainFrame.waitUntilComplete();
          await polyfill();
        },
        resize(width: number, height = 768) {
          page.setViewport({ height, width });
        },
        async back() {
          page.mainFrame.window.history.back();
          await page.mainFrame.waitUntilComplete();
          await polyfill();
        },
        async forward() {
          page.mainFrame.window.history.forward();
          await page.mainFrame.waitUntilComplete();
          await polyfill();
        },
        async waitfor(fn: () => boolean, timeout = 1000) {
          const start = Date.now();
          while (Date.now() - start < timeout) {
            await page.mainFrame.waitUntilComplete();
            if (fn()) return;
            await new Promise(resolve => setTimeout(resolve, 10));
          }
          throw new Error("Timed out waiting for app state change");
        },
        pathname() {
          return page.mainFrame.window.location.pathname;
        },
        async [Symbol.asyncDispose]() {
          await page.close();
        },
        get window() {
          return page.mainFrame.window;
        },
      };
    },
    async close() {
      await close();
    },
    async [Symbol.asyncDispose]() {
      await close();
    },
  };
}
