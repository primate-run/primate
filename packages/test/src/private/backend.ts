import async_schema from "#backend/async";
import setup from "#setup";
import fn from "@rcompat/fn";
import http from "@rcompat/http";
import test from "@rcompat/test";
import type { Dict } from "@rcompat/type";
import is from "@rcompat/is";

const sleep = (milliseconds: number) =>
  new Promise(resolve => setTimeout(resolve, milliseconds));

function websocket(origin: string, scope: string) {
  const url = new URL(`/response/ws?scope=${scope}`, origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  const received = messages(socket, 2);
  return new Promise<{
    received: Promise<(string | ArrayBuffer)[]>;
    socket: WebSocket;
  }>((resolve, reject) => {
    socket.addEventListener("open", () => resolve({ received, socket }), {
      once: true,
    });
    socket.addEventListener("error", reject, { once: true });
  });
}

function messages(socket: WebSocket, count: number) {
  const values: (string | ArrayBuffer)[] = [];
  return new Promise<(string | ArrayBuffer)[]>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(
      "timed out waiting for backend WebSocket messages: "
        + JSON.stringify(values),
    )), 5_000);
    socket.addEventListener("message", event => {
      values.push(event.data);
      if (values.length === count) {
        clearTimeout(timeout);
        resolve(values);
      }
    });
  });
}

function multipart(body: unknown) {
  // Accept either a prebuilt FormData or a plain object
  if (body instanceof FormData) {
    return body;
  } else {
    const fd = new FormData();
    for (const [k, v] of Object.entries(body ?? {})) {
      // Strings like a real form; files/blobs should be appended by caller
      fd.append(k, is.nullish(v) ? "" : String(v));
    }
    return fd;
  }
}

function backend(dirname: string) {
  const browser = setup(dirname, { transport: true });

  test.ended(async () => {
    await browser.close();
  });

  test.group("request", () => {
    test.case("url.pathname", async assert => {
      await using tab = await browser.open();
      assert(await tab.text("/request/pathname")).equals("/request/pathname");
    });
  });

  test.case("request", async assert => {
    await using tab = await browser.open();
    assert(await tab.text("/request/query?foo=bar")).equals("bar");
    assert(await tab.text("/request/query?bar=foo")).equals("foo missing");
  });

  test.case("redirected", async assert => {
    await using tab = await browser.open();
    assert(await tab.text("/redirected")).equals("Redirected!");
  });

  test.group("body", () => {
    type Case = {
      name: string;
      mime: string;
      body: unknown;
      serializer: (x: any) => BodyInit;
      accessor: "text" | "json";
    };

    const cases: Case[] = [
      {
        name: "text",
        mime: http.MIME.TEXT_PLAIN,
        body: "Hi!",
        serializer: fn.identity,
        accessor: "text",
      },
      {
        name: "json",
        mime: http.MIME.APPLICATION_JSON,
        body: { foo: "bar", baz: 1 },
        serializer: JSON.stringify,
        accessor: "json",
      },
      {
        name: "form",
        mime: http.MIME.APPLICATION_X_WWW_FORM_URLENCODED,
        body: { foo: "bar", baz: "1" },
        serializer: (x: any) => new URLSearchParams(x).toString(),
        accessor: "json",
      },
      {
        name: "multipart",
        mime: http.MIME.MULTIPART_FORM_DATA,
        body: { foo: "bar", baz: "1" },
        serializer: (body: unknown) => multipart(body),
        accessor: "json",
      },
      {
        name: "multipart-file",
        mime: http.MIME.MULTIPART_FORM_DATA,
        body: {
          baz: 1,
          foo: "bar",
          greeting: {
            content: "Hello from a file!",
            name: "greeting.txt",
            size: 18,
            type: "text/plain",
          },
        },
        serializer: (x: any) => {
          const fd = new FormData();
          fd.append("baz", String(x.baz));
          fd.append("foo", x.foo);
          fd.append(
            "greeting",
            new File([x.greeting.content], x.greeting.name, {
              type: x.greeting.type,
            }),
          );
          return fd;
        },
        accessor: "json",
      },
      {
        name: "blob",
        mime: http.MIME.APPLICATION_OCTET_STREAM,
        body: {
          head: [222, 173, 190, 239],
          size: 6,
          type: "application/octet-stream",
        },
        serializer: (x: any) => new Uint8Array([...x.head, 0x00, 0x01]),
        accessor: "json",
      },
    ];

    const method = "POST";
    for (const { name, mime, body, serializer, accessor } of cases) {
      test.case(name, async assert => {
        await using tab = await browser.open();
        const headers: Dict<string> = {};
        if (mime !== http.MIME.MULTIPART_FORM_DATA) {
          headers["Content-Type"] = mime;
        }
        const response = await tab.fetch(`/body/${name}`, {
          method,
          body: serializer(body),
          headers,
        });
        assert(await response[accessor]()).equals(body);
      });
    }
  });

  test.group("response", () => {
    const cases: {
      as: "text" | "json";
      type: string;
      expected: unknown;
    }[] = [
        { as: "text", type: "string", expected: "Hello, world!" },
        { as: "json", type: "array", expected: [{ foo: "bar" }, { foo: 1 }] },
        { as: "json", type: "tuple", expected: [{ foo: "bar" }, { foo: 1 }] },
        { as: "json", type: "dict", expected: { foo: "bar", bar: 1 } },
      ];
    for (const { as, type, expected } of cases) {
      test.case(type, async assert => {
        await using tab = await browser.open();
        assert(await tab[as](`/response/${type}`)).equals(expected);
      });
    }
    test.case("null", async assert => {
      await using tab = await browser.open();
      assert((await tab.fetch("/response/null")).status)
        .equals(http.Status.NO_CONTENT);
    });
    test.case("explicit response helpers", async assert => {
      await using tab = await browser.open();
      const text = await tab.fetch("/response/helpers?type=text");
      assert(text.status).equals(202);
      assert(await text.text()).equals("created");

      const json = await tab.fetch("/response/helpers?type=json");
      assert(json.status).equals(201);
      assert(await json.json()).equals({ ok: true });

      const binary = await tab.fetch("/response/helpers?type=binary");
      assert([...new Uint8Array(await binary.arrayBuffer())])
        .equals([0, 127, 128, 255]);

      const aborted = await tab.fetch("/response/helpers?type=abort");
      assert(aborted.status).equals(418);
      assert(await aborted.text()).equals("teapot");

      assert((await tab.fetch("/response/helpers?type=null")).status)
        .equals(204);
    });
    test.case("page selects the matched route and renders props",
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
        assert(tab.get('main[data-page="other"]').text())
          .equals("other page");
        assert((await tab.fetch("/response/page/missing")).status).equals(500);
      });
    test.case("SSE streams stay isolated and clean up", async assert => {
      await using tab = await browser.open();
      const responses = await Promise.all(["A", "B"].map(scope =>
        tab.fetch(`/response/sse?scope=${scope}`)));
      assert(await Promise.all(responses.map(response => response.text())))
        .equals([
          "event: scope\ndata:\"A\"\n\n",
          "event: scope\ndata:\"B\"\n\n",
        ]);

      const held = await tab.fetch("/response/sse?scope=cancel&hold=1");
      const reader = held.body!.getReader();
      assert(new TextDecoder().decode((await reader.read()).value))
        .equals("event: scope\ndata:\"cancel\"\n\n");
      assert(await tab.json("/response/sse?scope=cancel&emit=1"))
        .equals({ sent: true });
      assert(new TextDecoder().decode((await reader.read()).value))
        .equals("event: late\ndata:\"cancel\"\n\n");
      await reader.cancel();
      await sleep(25);
      assert(await tab.json("/response/sse?scope=cancel&probe=1"))
        .equals({ cleanups: 1 });
      assert(await tab.json("/response/sse?scope=cancel&emit=1"))
        .equals({ sent: false });
    });

    test.case("WebSockets retain per-request callback state", async assert => {
      await using tab = await browser.open();
      await tab.goto("/");
      const connections = await Promise.all([
        websocket(tab.window.location.origin, "A"),
        websocket(tab.window.location.origin, "B"),
      ]);
      try {
        connections[0].socket.send("one");
        connections[1].socket.send("two");
        assert(await Promise.all(connections.map(({ received }) => received)))
          .equals([
          ["open-A", "A:one"],
          ["open-B", "B:two"],
        ]);
      } finally {
        await Promise.all(connections.map(({ socket }) =>
          new Promise<void>(resolve => {
            socket.addEventListener("close", () => resolve(), { once: true });
            socket.send("close");
          })));
      }
      await sleep(25);
      assert(await tab.json("/response/ws?scope=A&probe=1"))
        .equals({ closures: 1 });
      assert(await tab.json("/response/ws?scope=B&probe=1"))
        .equals({ closures: 1 });
    });
    test.case("rejects a non-upgrade WebSocket request", async assert => {
      await using tab = await browser.open();
      const rejected = await tab.fetch("/response/ws?scope=rejected");
      assert(rejected.status).equals(400);
      assert(await tab.json("/response/ws?scope=rejected&probe=1"))
        .equals({ closures: 0 });
    });
  });

  test.case("response", async assert => {
    await using tab = await browser.open();

    const r_error = await tab.fetch("/response/error");
    assert(r_error.status).equals(http.Status.NOT_FOUND);

    await tab.goto("/response/error-body");

    const r_redirect = await tab.fetch("/response/redirect", {
      redirect: "manual",
    });
    assert(r_redirect.status).equals(http.Status.FOUND);
    assert(r_redirect.headers.get("Location")).equals("/redirected");

    const r_redirect_status = await tab.fetch("/response/redirect-status", {
      redirect: "manual",
    });
    assert(r_redirect_status.status).equals(http.Status.MOVED_PERMANENTLY);
    assert(r_redirect_status.headers.get("Location")).equals("/redirected");

    await tab.goto("/response/view");
    const inner = "<h1>View</h1> Hello, world.";
    assert(tab.get("body").text()).nequals("");
    assert(tab.get("div").html()).equals(inner);
  });

  test.case("partial view", async assert => {
    await using tab = await browser.open();
    const r = await tab.fetch("/response/view-partial");
    const text = await r.text();
    const inner = "<h1>View</h1> Hello, world.";
    assert(text.includes(`<div>${inner}</div>`)).true();
    assert(text.includes("<html>")).false();
    assert(text.includes("<body>")).false();
  });

  test.group("session", () => {
    test.case("create", async assert => {
      await using tab = await browser.open();
      const response = await tab.fetch("/session/create");
      const set_cookie = response.headers.get("Set-Cookie");
      assert(set_cookie?.includes("session_id=")).true();
      assert(await response.json()).equals({ foo: "bar" });
    });

    test.case("stale-cookie", async assert => {
      await using tab = await browser.open();

      // Send a request with a cookie that doesn't exist in the store
      const response = await tab.fetch("/session/get", {
        headers: {
          Cookie: "session_id=a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5",
        },
      });

      assert(response.status).equals(http.Status.NO_CONTENT);
      const set_cookie = response.headers.get("Set-Cookie");
      assert(set_cookie?.includes("Max-Age=0")).true();
    });

    /*test.case("new", async assert => {
      await using tab = await browser.open();
      assert(await tab.text("/session/new")).equals("no session");
      const response = await tab.fetch("/session/create");
      const set_cookie = response.headers.get("Set-Cookie");
      assert(set_cookie).not.null();
      const json = await tab.json("/session/new");
      assert(json).equals({
        id: set_cookie!.slice("session_id=".length),
        foo: "bar",
      });
    });*/
  });

  test.group("i18n", () => {
    test.case("t", async assert => {
      await using tab = await browser.open();
      const expected = "Hi John, would you like 5 apples?";
      assert(await tab.text("/i18n/t")).equals(expected);
    });

    test.case("locale", async assert => {
      await using tab = await browser.open();
      assert(await tab.text("/i18n/locale")).equals("en-US");
    });

    test.case("nested", async assert => {
      await using tab = await browser.open();
      assert(await tab.text("/i18n/nested")).equals("baz: 4");
    });
  });

  return browser;
}

backend.async = async_schema;

export default backend;
