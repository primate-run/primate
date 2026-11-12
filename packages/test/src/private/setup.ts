import build from "@primate/core/build";
import runtime from "@rcompat/runtime";
import type { JSONValue } from "@rcompat/type";
import type { Element } from "happy-dom";
import { Browser } from "happy-dom";
import is from "@rcompat/is";

const test_origin = "https://primate.test";

type Options = {
  transport?: boolean;
};

type RequestHooks = {
  prepare?(url: string, init: RequestInit): RequestInit;
  response?(response: Response, url: string): void;
};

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

export default function setup(dirname: string, setup_options: Options = {}) {
  const ready = (async () => {
    const root = await runtime.projectRoot(dirname);
    const build_app = await build(root, {
      mode: setup_options.transport === true ? "production" : "testing",
    });
    if (setup_options.transport === true) {
      const server = await build_app.serve();
      const browser = new Browser({
        settings: {
          enableJavaScriptEvaluation: true,
          enableCSSFileLoading: true,
          suppressInsecureJavaScriptEnvironmentWarning: true,
        },
      });
      return {
        browser,
        origin: server.url,
        request: async (url: string, init: RequestInit = {}) => {
          const response = await globalThis.fetch(url, init);
          return {
            redirected: response.redirected,
            response,
            url: response.url,
          };
        },
        root,
        stop: () => server.stop(),
      };
    }

    const app = await build_app.test();

    async function request(
      url: string,
      init: RequestInit = {},
      redirects = 0,
      hooks: RequestHooks = {},
    ): Promise<{ redirected: boolean; response: Response; url: string }> {
      const prepared = hooks.prepare?.(url, init) ?? init;
      const response = await app.request(new Request(url, prepared));
      hooks.response?.(response, url);
      const location = response.headers.get("location");
      if (is.null(location) || ![301, 302, 303, 307, 308].includes(
        response.status,
      )) {
        return { redirected: redirects > 0, response, url };
      }
      if (prepared.redirect === "manual") {
        return { redirected: redirects > 0, response, url };
      }
      if (prepared.redirect === "error") {
        throw new TypeError("Redirect not allowed");
      }
      if (redirects === 20) throw new TypeError("Too many redirects");

      const method = prepared.method?.toUpperCase() ?? "GET";
      const rewrite = response.status === 303
        || ((response.status === 301 || response.status === 302)
          && method === "POST");
      const next_init = rewrite
        ? { ...prepared, body: undefined, method: "GET" }
        : prepared;
      const next_url = new URL(location, url);
      if (next_url.origin !== new URL(url).origin) {
        const headers = new Headers(next_init.headers);
        for (const name of ["authorization", "cookie", "proxy-authorization"]) {
          headers.delete(name);
        }
        const external_init = hooks.prepare?.(next_url.href, {
          ...next_init,
          headers,
        }) ?? { ...next_init, headers };
        const external = await globalThis.fetch(next_url, external_init);
        return {
          redirected: true,
          response: external,
          url: external.url,
        };
      }
      return request(next_url.href, next_init, redirects + 1, hooks);
    }

    const browser = new Browser({
      settings: {
        enableJavaScriptEvaluation: true,
        // The test browser needs app stylesheets; Happy DOM 21 disables them
        // by default. Requests to the test origin use the app interceptor.
        enableCSSFileLoading: true,
        fetch: {
          interceptor: {
            async beforeAsyncRequest({ request: intercepted, window }) {
              if (new URL(intercepted.url).origin !== test_origin) return;
              const headers = new Headers();
              intercepted.headers.forEach((value, name) => {
                headers.append(name, value);
              });
              const method = intercepted.method.toUpperCase();
              const body = method === "GET" || method === "HEAD"
                ? undefined
                : await intercepted.arrayBuffer();
              const { redirected, response, url } = await request(
                intercepted.url,
                {
                  body,
                  headers,
                  method,
                  redirect: intercepted.redirect,
                },
                0,
                {
                  prepare(target_url, init) {
                    const next_headers = new Headers(init.headers);
                    next_headers.delete("cookie");
                    const cookies = browser.defaultContext.cookieContainer
                      .getCookies(new window.URL(target_url), false)
                      .map(cookie => `${cookie.key}=${cookie.value ?? ""}`)
                      .join("; ");
                    if (intercepted.credentials !== "omit"
                      && cookies.length > 0) {
                      next_headers.set("cookie", cookies);
                    }
                    return { ...init, headers: next_headers };
                  },
                  response(received) {
                    for (const cookie of received.headers.getSetCookie()) {
                      window.document.cookie = cookie;
                    }
                  },
                },
              );
              const result = new window.Response(
                response.body as ConstructorParameters<
                  typeof window.Response
                >[0],
                {
                  headers: Object.fromEntries(response.headers),
                  status: response.status,
                  statusText: response.statusText,
                },
              );
              Object.assign(result, { redirected, url });
              return result;
            },
          },
        },
        suppressInsecureJavaScriptEnvironmentWarning: true,
      },
    });

    return {
      browser,
      origin: test_origin,
      request,
      root,
      stop: () => app.stop(),
    };
  })();
  async function close() {
    const { browser, stop } = await ready;
    await browser.close();
    stop();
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
      const { browser, origin, request } = await ready;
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

      const resolve_url = (url: string) => url.startsWith("/")
        ? origin + url
        : new URL(url, origin).href;

      function basefetch(url: string, options?: RequestInit) {
        return request(resolve_url(url), options)
          .then(({ response }) => response);
      }

      return {
        async goto(url: string) {
          await page.goto(resolve_url(url));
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
