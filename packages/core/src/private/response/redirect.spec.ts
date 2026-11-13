import redirect from "#response/redirect";
import http from "@rcompat/http";
import test from "@rcompat/test";

const base = "https://primate.run/account/login";

const app = {
  respond(body: BodyInit | null, init: ResponseInit) {
    return new Response(body, init);
  },
};

function response(
  location: Parameters<typeof redirect>[0],
  init?: Parameters<typeof redirect>[1],
  client = false,
  request_url = base,
) {
  const request = {
    headers: { try: () => client ? "true" : undefined },
    url: new URL(request_url),
  };
  return redirect(location, init)(app as any, {}, request as any) as Response;
}

test.case("normalizes same-origin redirect locations", assert => {
  assert(response("/next?value=%2F#target").headers.get("Location"))
    .equals("/next?value=%2F#target");
  assert(response("https://primate.run/next").headers.get("Location"))
    .equals("/next");
  assert(response("../next").headers.get("Location")).equals("/next");
});

test.case("encodes structured redirect targets", assert => {
  const result = response({
    pathname: "/search results/%2F",
    query: { page: 2, term: "a/b" },
  });
  assert(result.headers.get("Location"))
    .equals("/search%20results/%252F?page=2&term=a%2Fb");
});

test.case("requires explicit external redirects", assert => {
  for (const location of [
    "https://example.com/login",
    "//example.com/login",
    "\\\\example.com/login",
  ]) {
    assert(() => response(location)).throws(TypeError);
  }
  assert(response("https://example.com/login", {
    allowExternal: true,
  }).headers.get("Location")).equals("https://example.com/login");
});

test.case("rejects unsafe or oversized locations", assert => {
  for (const location of [
    "/next\r\nX-Injected: true",
    "/next\\evil",
    "javascript:alert(1)",
  ]) {
    assert(() => response(location)).throws(TypeError);
  }
  assert(() => response("/é", { maxLocationBytes: 3 })).throws(TypeError);
  assert(response("/é", { maxLocationBytes: 7 }).headers.get("Location"))
    .equals("/%C3%A9");
});

test.case("applies the boundary to enhanced navigation headers", assert => {
  assert(() => response("//example.com/away", {}, true)).throws(TypeError);
  const result = response("/next#target", { status: 303 }, true);
  assert(result.status).equals(http.Status.NO_CONTENT);
  assert(result.headers.get("Primate-Redirect")).equals("/next#target");
  assert(result.headers.get("Primate-Redirect-Status")).equals("303");
  assert(result.headers.get("Location")).equals(null);
});

test.case("replaces caller redirect headers case-insensitively", assert => {
  const initial_headers = {
    location: "https://evil.invalid/ordinary",
    "pRiMaTe-ReDiReCt": "https://evil.invalid/client",
    "Primate-Redirect-Status": "307",
    "X-Preserved": "yes",
  };
  const ordinary = response("/safe", { headers: initial_headers });
  assert(ordinary.headers.get("Location")).equals("/safe");
  assert(ordinary.headers.get("Primate-Redirect")).equals(null);
  assert(ordinary.headers.get("Primate-Redirect-Status")).equals(null);
  assert(ordinary.headers.get("X-Preserved")).equals("yes");

  const client = response("/safe", {
    headers: initial_headers,
    status: 303,
  }, true);
  assert(client.headers.get("Location")).equals(null);
  assert(client.headers.get("Primate-Redirect")).equals("/safe");
  assert(client.headers.get("Primate-Redirect-Status")).equals("303");
  assert(client.headers.get("X-Preserved")).equals("yes");
});

test.case("dot segments cannot turn same-origin redirects into another host",
  assert => {
    for (const client of [false, true]) {
      const header = client ? "Primate-Redirect" : "Location";
      for (const target of [
        "/.//evil.example/x", "/..//evil.example/x",
        "/a/..//evil.example/x", "/%2e//evil.example/x",
        "https://primate.run/.//evil.example/x",
        { pathname: "/.//evil.example/x" },
      ]) {
        const emitted = response(target, {}, client).headers.get(header)!;
        assert(emitted).equals("/evil.example/x");
        assert(new URL(emitted, base).origin).equals(new URL(base).origin);
      }
      const emitted = response("./..//evil.example/x", {}, client)
        .headers.get(header)!;
      assert(emitted).equals("/evil.example/x");
    }
  });

test.case("relative redirects from double-slash request paths stay same-origin",
  assert => {
    const request_url = "https://primate.run//evil.example/settings";
    for (const client of [false, true]) {
      const header = client ? "Primate-Redirect" : "Location";
      for (const [target, expected] of [
        ["?saved=1", "/evil.example/settings?saved=1"],
        ["#done", "/evil.example/settings#done"],
        ["./", "/evil.example/"],
      ]) {
        const emitted = response(target, {}, client, request_url)
          .headers.get(header)!;
        assert(emitted).equals(expected);
        assert(new URL(emitted, request_url).origin)
          .equals("https://primate.run");
      }
    }
  });

test.case("explicit external redirect output remains unchanged", assert => {
  assert(response("https://example.com/.//next", { allowExternal: true })
    .headers.get("Location")).equals("https://example.com//next");
  assert(response("/.//next", { allowExternal: true }).headers.get("Location"))
    .equals("//next");
});
