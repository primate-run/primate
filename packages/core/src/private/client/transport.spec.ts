import transport from "#client/transport";
import test from "@rcompat/test";
import is from "@rcompat/is";

test.case("recognizes streamed page responses", assert => {
  const response = new Response(null, { headers: {
    "Content-Type": "application/x-ndjson",
    "Primate-Response": "view",
  } });

  assert(transport.is_page(response)).true();
  assert(transport.is_json(response)).false();
});

test.case(
  "client transport preserves redirect-chain fragments",
  async assert => {
    const original_fetch = globalThis.fetch;
    const original_location = Object.getOwnPropertyDescriptor(
      globalThis,
      "location",
    );
    type Call = {
      body: BodyInit | null | undefined;
      method?: string;
      url: string;
    };
    const calls: Call[] = [];

    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL("https://primate.run/current"),
    });
    globalThis.fetch = async (input, init) => {
      const url = input.toString();
      calls.push({ body: init?.body, method: init?.method, url });
      if (url === "/start") {
        return new Response(null, {
          headers: {
            "Primate-Redirect": "/middle?step=1#intermediate",
            "Primate-Redirect-Status": "302",
          },
          status: 204,
        });
      }
      if (url === "/middle?step=1") {
        return new Response(null, {
          headers: {
            "Primate-Redirect": "/end?done=yes#target",
            "Primate-Redirect-Status": "303",
          },
          status: 204,
        });
      }
      if (url === "/external-start") {
        return new Response(null, {
          headers: {
            "Primate-Redirect": "https://example.com/away#external-target",
            "Primate-Redirect-Status": "302",
          },
          status: 204,
        });
      }
      return new Response("{}", {
        headers: { "Content-Type": "application/json" },
      });
    };

    try {
      const body = new URLSearchParams({ value: "one" });
      const result = await transport.refetch("/start", {
        body,
        method: "POST",
      });
      assert(result.redirected).true();
      assert(result.requested.pathname).equals("/end");
      assert(result.requested.search).equals("?done=yes");
      assert(result.requested.hash).equals("#target");
      assert(calls.map(call => call.url)).equals([
        "/start",
        "/middle?step=1",
        "/end?done=yes",
      ]);
      assert(calls.map(call => call.method)).equals(["POST", "GET", "GET"]);
      assert(calls[0].body).equals(body);
      assert(calls[1].body).equals(undefined);

      const external = await transport.refetch("/external-start");
      assert(external.redirected).true();
      assert(external.requested.toString()).equals(
        "https://example.com/away#external-target",
      );
      assert(calls.at(-1)?.url).equals("/external-start");
    } finally {
      globalThis.fetch = original_fetch;
      if (is.undefined(original_location)) {
        Reflect.deleteProperty(globalThis, "location");
      } else {
        Object.defineProperty(globalThis, "location", original_location);
      }
    }
  },
);
