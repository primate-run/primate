import FileRouter from "#route/FileRouter";
import { Code } from "#route/file-router-errors";
import type MatchedRoute from "#route/MatchedRoute";
import type { Asserter } from "@rcompat/test";
import test from "@rcompat/test";
import type { Dict } from "@rcompat/type";

class Expect {
  #match?: MatchedRoute;
  #assert: Asserter;

  constructor(assert: Asserter, match?: MatchedRoute) {
    this.#assert = assert;
    this.#match = match;
  }

  get #ok() {
    this.#assert(this.#match !== undefined).true();
    return this.#match!;
  }

  path(expected: string) {
    this.#assert(this.#ok.path).equals(expected);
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
  test.case("rejects duplicate dynamic routes", assert => {
    assert(() => init(assert, ["user/[id]", "user/[name]"]))
      .throws(Code.double_route);
    assert(() => init(assert, ["files/[...a]", "files/[...b]"]))
      .throws(Code.double_route);
  });

  test.case("allows one catch and one rest sibling", assert => {
    init(assert, ["files/[name]", "files/[...path]"]);
  });

  test.case("rejects duplicate params in one route", assert => {
    assert(() => init(assert, ["user/[id]/post/[id]"]))
      .throws(Code.double_param);
  });

  test.case("requires optional and rest routes to be leaves", assert => {
    assert(() => init(assert, ["user/[[id]]/profile"]))
      .throws(Code.optional_route);
    assert(() => init(assert, ["files/[...path]/edit"]))
      .throws(Code.rest_route);
  });

  test.case("rejects file and index collisions", assert => {
    assert(() => init(assert, ["user", "user/index"]))
      .throws(Code.double_route);
  });
});

test.group("file router special files", () => {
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
