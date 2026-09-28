import { Code } from "#errors";
import router from "#route/router";
import test from "@rcompat/test";
import p from "pema";

test.case("query schemas reject case-variant keys", assert => {
  const query = p({ sortBy: p.string, sortby: p.string });
  assert(() => router.add(
    "/query-schema-case-collision",
    "get",
    () => null,
    { query },
  )).throws(Code.build_query_schema_key_collision);
});
