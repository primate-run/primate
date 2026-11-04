import errors from "#errors";
import router from "#route/router";
import test from "@rcompat/test";
import p from "pema";

const Code = errors.Code;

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
