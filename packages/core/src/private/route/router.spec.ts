import errors from "#errors";
import router from "#route/router";
import test from "@rcompat/test";
import p from "pema";
import route from "#route";

const Code = errors.Code;

test.case("body limits reject invalid route values at registration", assert => {
  const invalid = [0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1];
  for (const limit of invalid) {
    assert(() => route.with({ limit }, () => null))
      .throws(Code.build_invalid_body_limit);
    assert(() => router.add("/bad-limit", "post", () => null, { limit }))
      .throws(Code.build_invalid_body_limit);
  }
});

test.case("query schemas reject case-variant keys", assert => {
  const query = p({ sortBy: p.string, sortby: p.string });
  assert(() => router.add(
    "/query-schema-case-collision",
    "get",
    () => null,
    { query },
  )).throws(Code.build_query_schema_key_collision);
});

test.case("route schema diagnostics use canonical path, not source casing",
  assert => {
    router.add("Users/[UserID]", "get", () => null,
      { path: p({ UserID: p.string }) });
    try {
      router.add("Users/[UserID]", "post", () => null,
        { path: p({ userid: p.string }) });
      assert(false).true();
    } catch (error) {
      assert((error as Error).message.includes("/users/[userid]")).true();
      assert((error as Error).message.includes("UserID")).true();
    }
  });
