import FileRouter from "#route/FileRouter";
import file_router_errors from "#route/file-router-errors";
import group from "#route/group";
import type MatchedRoute from "#route/MatchedRoute";
import type { Asserter } from "@rcompat/test";
import test from "@rcompat/test";
import type { Dict } from "@rcompat/type";
import is from "@rcompat/is";

const Code = file_router_errors.Code;

class Expect {
  #match?: MatchedRoute;
  #assert: Asserter;

  constructor(assert: Asserter, match?: MatchedRoute) {
    this.#assert = assert;
    this.#match = match;
  }

  get #ok() {
    this.#assert(is.defined(this.#match)).true();
    return this.#match!;
  }

  path(expected: string) {
    this.#assert(this.#ok.path).equals(expected);
    return this;
  }

  route(expected: string) {
    const match = this.#ok as MatchedRoute & { route: string };
    this.#assert(match.route).equals(expected);
    return this;
  }

  params(expected: Dict) {
    this.#assert(this.#ok.params).equals(expected);
    return this;
  }

  specials(expected: Partial<Record<string, string[]>>) {
    this.#assert(this.#ok.specials).equals(expected);
    return this;
  }

  fail() {
    this.#assert(this.#match).undefined();
  }
}

function init(assert: Asserter, paths: string[]) {
  const router = FileRouter.init({
    extensions: [".ts"],
    specials: {
      error: { recursive: false },
      hook: { recursive: true },
      layout: { recursive: true },
    },
  }, paths);
  return {
    depth: router.depth.bind(router),
    expect(pathname: string) {
      return new Expect(assert, router.match(
        new Request(`http://localhost${pathname}`),
      ));
    },
  };
}

test.group("file router matching", () => {
  test.case("keeps declared parameter names in client URL patterns", assert => {
    assert(group.route_pattern("(Api)/PascalDir/[UserID]"))
      .equals("pascaldir/[UserID]");
    assert(group.route_id("(Api)/PascalDir/[UserID]"))
      .equals("/pascaldir/[userid]");
  });
  test.case("lowercases static route identity without changing captures",
    assert => {
      const router = init(assert, [
        "Route", "ExtendedRoute", "extended-route",
        "MixedDir/Index", "Users/[UserID]/Profile",
      ]);
      router.expect("/route").path("Route").route("/route");
      router.expect("/ROUTE").path("Route");
      router.expect("/extendedroute").path("ExtendedRoute");
      router.expect("/extended-route").path("extended-route");
      router.expect("/mixeddir").path("MixedDir/Index")
        .route("/mixeddir");
      router.expect("/MixedDir/INDEX").path("MixedDir/Index");
      router.expect("/USERS/MiXeD/Profile")
        .path("Users/[UserID]/Profile")
        .route("/users/[userid]/profile")
        .params({ UserID: "MiXeD" });
    });
  test.case("does not consume index-spelled dynamic values", assert => {
    for (const value of ["index", "Index", "INDEX", "InDeX"]) {
      const catch_router = init(assert, ["users/[UserID]"]);
      catch_router.expect(`/users/${value}`).path("users/[UserID]")
        .params({ UserID: value });
      const rest_router = init(assert, ["files/[...path]"]);
      rest_router.expect(`/files/${value}`).params({ path: value });
      rest_router.expect(`/files/a/${value}`)
        .params({ path: `a/${value}` });
    }
    const index_router = init(assert, ["MixedDir/Index"]);
    index_router.expect("/mixeddir/Index").path("MixedDir/Index")
      .route("/mixeddir");
    index_router.expect("/mixeddir").path("MixedDir/Index");
  });
  test.case("normalizes slashes and index paths", assert => {
    const router = init(assert, ["index", "blog/index"]);
    ["/", "//", "/index", "//index//"]
      .forEach(path => router.expect(path).path("index"));
    ["/blog", "/blog/", "/blog/index", "//blog//index//"]
      .forEach(path => router.expect(path).path("blog/index"));
  });

  test.case("matches static routes before dynamic routes", assert => {
    const router = init(assert, ["profile", "[id]"]);
    router.expect("/profile").path("profile").params({});
    router.expect("/alice").path("[id]").params({ id: "alice" });
  });

  test.case("falls back when a static branch fails deeper", assert => {
    const router = init(assert, ["files/static/deep", "files/[...path]"]);
    router.expect("/files/static/deep").path("files/static/deep");
    router.expect("/files/static/missing").path("files/[...path]")
      .params({ path: "static/missing" });
  });

  test.case("ranks catches before rest routes", assert => {
    const router = init(assert, ["files/[name]", "files/[...path]"]);
    router.expect("/files/readme").path("files/[name]")
      .params({ name: "readme" });
    router.expect("/files/a/b").path("files/[...path]")
      .params({ path: "a/b" });
  });

  test.case("matches nested dynamic and optional leaves", assert => {
    const router = init(assert, [
      "user/[id]/profile/[[tab]]",
    ]);
    router.expect("/user/42/profile").params({ id: "42" });
    router.expect("/user/42/profile/security")
      .params({ id: "42", tab: "security" });
    router.expect("/user/profile").fail();
  });

  test.case("matches required and optional rest leaves", assert => {
    const required = init(assert, ["files/[...path]"]);
    required.expect("/files").fail();
    required.expect("/files/a/b").params({ path: "a/b" });
    const optional = init(assert, ["archive/[[...path]]"]);
    optional.expect("/archive").params({});
    optional.expect("/archive/a/b").params({ path: "a/b" });
  });

  test.case("decodes params and preserves invalid encodings", assert => {
    const router = init(assert, ["user/[name]"]);
    router.expect("/user/hello%20world").params({ name: "hello world" });
    router.expect("/user/%E0%A4%A").params({ name: "%E0%A4%A" });
  });
});

test.group("file router validation", () => {
  test.case("rejects case-only and duplicate source routes", assert => {
    for (const paths of [
      ["Route", "route"],
      ["Route", "Route"],
      ["Dir/Index", "dir/index"],
      ["Dir", "dir/Index"],
      ["[ID]", "[id]"],
    ]) {
      assert(() => init(assert, paths)).throws(Code.double_route);
    }
    try {
      init(assert, ["Dir", "dir/Index"]);
      assert(false).true();
    } catch (error) {
      const message = (error as Error).message;
      assert(message.includes("/dir")).true();
      assert(message.includes("Dir")).true();
      assert(message.includes("dir/Index")).true();
    }
  });

  test.case("startup rejects canonical duplicates with original source names",
    assert => {
      const config = { extensions: [".ts", ".kt"], specials: {} };
      try {
        FileRouter.init(config, ["Route", "route"],
          ["Route.kt", "route.ts"]);
        assert(false).true();
      } catch (error) {
        const message = (error as Error).message;
        assert(message.includes("/route")).true();
        assert(message.includes("Route.kt")).true();
        assert(message.includes("route.ts")).true();
      }
    });
  test.case("rejects duplicate dynamic routes", assert => {
    assert(() => init(assert, ["user/[id]", "user/[name]"]))
      .throws(Code.double_route);
    assert(() => init(assert, ["files/[...a]", "files/[...b]"]))
      .throws(Code.double_route);
    try {
      init(assert, ["User/[ID]/Profile", "user/[name]/Settings"]);
      assert(false).true();
    } catch (error) {
      const message = (error as Error).message;
      assert(message.includes("/user/[name]")).true();
      assert(message.includes("User/[ID]/Profile")).true();
      assert(message.includes("user/[name]/Settings")).true();
    }
  });

  test.case("allows one catch and one rest sibling", assert => {
    init(assert, ["files/[name]", "files/[...path]"]);
  });

  test.case("rejects duplicate params in one route", assert => {
    assert(() => init(assert, ["user/[id]/post/[id]"]))
      .throws(Code.double_param);
    assert(() => init(assert, ["user/[ID]/post/[id]"]))
      .throws(Code.double_param);
  });

  test.case("requires optional and rest routes to be leaves", assert => {
    assert(() => init(assert, ["user/[[id]]/profile"]))
      .throws(Code.optional_route);
    assert(() => init(assert, ["files/[...path]/edit"]))
      .throws(Code.rest_route);
    try {
      init(assert, ["User/[[ID]]/Profile"]);
      assert(false).true();
    } catch (error) {
      assert((error as Error).message.includes("/user/[id]")).true();
    }
  });

  test.case("rejects file and index collisions", assert => {
    assert(() => init(assert, ["user", "user/index"]))
      .throws(Code.double_route);
  });
});

test.group("file router special files", () => {
  test.case("scopes all specials across root and virtual groups", assert => {
    for (const special of ["hook", "layout", "error"]) {
      const root = `+${special}`;
      const admin = `(admin)/+${special}`;
      const shop = `(shop)/+${special}`;
      const router = init(assert, [
        root, admin, shop, "(admin)/dashboard", "(shop)/cart", "index",
      ]);
      router.expect("/").specials({ [special]: [root] });
      router.expect("/dashboard").specials({
        [special]: special === "error" ? [admin] : [admin, root],
      });
      router.expect("/cart").specials({
        [special]: special === "error" ? [shop] : [shop, root],
      });
      for (const scope of ["(admin)", "(ADMIN)"]) {
        try {
          FileRouter.init({ specials: {} },
            [admin, `${scope}/+${special.toUpperCase()}`],
            [`(admin)/+${special}.ts`,
              `${scope}/+${special.toUpperCase()}.js`]);
          assert(false).true();
        } catch (error) {
          const message = (error as Error).message;
          assert(message.includes(`/(admin)/+${special}`)).true();
          assert(message.includes(`(admin)/+${special}.ts`)).true();
          assert(message.includes(`${scope}/+${special.toUpperCase()}.js`))
            .true();
        }
      }
    }
  });
  test.case("collects recursive and nearest non-recursive files", assert => {
    const router = init(assert, [
      "+layout",
      "+error",
      "user/+layout",
      "user/+error",
      "user/profile",
    ]);
    router.expect("/user/profile").path("user/profile").specials({
      error: ["user/+error"],
      layout: ["user/+layout", "+layout"],
    });
  });

  test.case("does not match special files as routes", assert => {
    const router = init(assert, ["index", "+layout"]);
    router.expect("/+layout").fail();
    router.expect("/").path("index").specials({ layout: ["+layout"] });
  });

  test.case("reports maximum special depth", assert => {
    const router = init(assert, [
      "+layout",
      "user/+layout",
      "user/deep/profile",
    ]);
    assert(router.depth("layout")).equals(2);
    assert(router.depth("hook")).equals(1);
  });
});

test.group("virtual route groups", () => {
  test.case("do not contribute URL segments", assert => {
    const router = init(assert, [
      "(reserved)/projects",
      "[namespace]/(reserved)/settings",
    ]);
    router.expect("/projects").path("(reserved)/projects");
    router.expect("/acme/settings")
      .path("[namespace]/(reserved)/settings")
      .params({ namespace: "acme" });
    router.expect("/reserved/projects").fail();
  });

  test.case("scope special files to their subtree", assert => {
    const router = init(assert, [
      "index",
      "(reserved)/+layout",
      "(reserved)/+hook",
      "(reserved)/projects",
    ]);
    router.expect("/").path("index").specials({});
    router.expect("/projects").path("(reserved)/projects").specials({
      hook: ["(reserved)/+hook"],
      layout: ["(reserved)/+layout"],
    });
  });

  test.case("supports nested virtual groups", assert => {
    const router = init(assert, [
      "(account)/+layout",
      "(account)/(settings)/+layout",
      "(account)/(settings)/profile",
    ]);
    router.expect("/profile").specials({
      layout: [
        "(account)/(settings)/+layout",
        "(account)/+layout",
      ],
    });
  });

  test.case("rejects URL collisions with all source paths", assert => {
    try {
      init(assert, ["(a)/projects", "(b)/projects"]);
      assert(false).true();
    } catch (error) {
      assert((error as Error).message.includes("/(a)/projects")).false();
      assert((error as Error).message.includes("(a)/projects")).true();
      assert((error as Error).message.includes("(b)/projects")).true();
    }
  });

  test.case("rejects grouped dynamic overlaps", assert => {
    for (const paths of [
      ["index", "(a)/[[id]]"],
      ["[id]", "(a)/[[slug]]"],
      ["[...rest]", "(a)/[id]"],
      ["(a)/[id]", "(b)/[[slug]]"],
      ["shop/[id]", "shop/(a)/[[slug]]"],
      ["shop", "shop/(a)/[[slug]]"],
    ]) {
      assert(() => init(assert, paths)).throws(Code.group_collision);
    }
  });

  test.case("reports every overlapping grouped source path", assert => {
    const paths = ["[id]", "(a)/[[slug]]", "(b)/[...rest]"];
    try {
      init(assert, paths);
      assert(false).true();
    } catch (error) {
      for (const path of paths) {
        assert((error as Error).message.includes(path)).true();
      }
    }
  });

  test.case("rejects invalid group names", assert => {
    assert(() => init(assert, ["(not valid)/projects"]))
      .throws(Code.invalid_group);
    assert(() => init(assert, ["()/projects"]))
      .throws(Code.invalid_group);
  });
});
