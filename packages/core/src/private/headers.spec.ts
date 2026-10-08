import merge_headers from "#headers";
import test from "@rcompat/test";

test.case("overrides names and retains repeated cookies", assert => {
  const headers = merge_headers(
    { "Cache-Control": "public", "X-Base": "yes" },
    [
      ["Cache-Control", "no-store"],
      ["Set-Cookie", "first=one; Path=/"],
      ["Set-Cookie", "second=two; Path=/"],
    ],
    { "Content-Type": "application/json" },
  );

  assert(headers.get("cache-control")).equals("no-store");
  assert(headers.get("content-type")).equals("application/json");
  assert(headers.get("x-base")).equals("yes");
  assert(headers.getSetCookie()).equals([
    "first=one; Path=/",
    "second=two; Path=/",
  ]);
});
