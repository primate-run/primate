import client from "#route/client";
import group from "#route/group";
import test from "@rcompat/test";

test.case("client routes lowercase static paths but preserve parameter keys",
  async assert => {
    const original = globalThis.fetch;
    let requested = "";
    globalThis.fetch = async input => {
      requested = String(input);
      return new Response();
    };
    try {
      const route = client.connect<{
        get(args: { path: { UserID: string } }): Promise<Response>;
      }>({ get: {} }, `/${group.route_pattern("PascalDir/[UserID]")}`);
      await route.get({ path: { UserID: "MiXeD" } });
      assert(requested).equals("/pascaldir/MiXeD");
    } finally {
      globalThis.fetch = original;
    }
  });
