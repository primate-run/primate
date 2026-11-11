import parse from "#request/parse";
import test from "@rcompat/test";

test.case("client request serialization excludes credentials", assert => {
  const session = "00000000-0000-4000-8000-000000000001";
  const request = parse(new Request("https://primate.run/path?key=value", {
    headers: {
      Authorization: "Bearer authorization-secret",
      Cookie: `session_id=${session}; private=cookie-secret`,
      "X-Proxy-Token": "proxy-secret",
    },
  }));
  request.context.set("private", { token: "context-secret" });

  const client = request.toJSON();
  const serialized = JSON.stringify(client);

  assert("headers" in client).false();
  assert("cookies" in client).false();
  assert("context" in client).false();
  assert(serialized.includes("authorization-secret")).false();
  assert(serialized.includes("cookie-secret")).false();
  assert(serialized.includes("proxy-secret")).false();
  assert(serialized.includes(session)).false();
  assert(serialized.includes("context-secret")).false();
  assert(client.query).equals({ key: "value" });

  assert(request.context.get("private"))
    .equals({ token: "context-secret" });

  assert(request.headers.get("Authorization"))
    .equals("Bearer authorization-secret");
  assert(request.cookies.get("session_id")).equals(session);
});
