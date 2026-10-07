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
) {
  const request = {
    headers: { try: () => client ? "true" : undefined },
    url: new URL(base),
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
