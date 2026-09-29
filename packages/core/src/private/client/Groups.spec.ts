import ClientGroups from "#client/Groups";
import config from "#config/index";
import { Code } from "#errors";
import test from "@rcompat/test";

const typecheck = (_: () => void) => {};

typecheck(() => {
  config({
    client: {
      groups: { public: "/" },
      routes: {
        // @ts-expect-error route values must name a configured group
        "/": "missing",
      },
    },
  });
});

const configured = () => new ClientGroups({
  groups: {
    public: "/",
    protected: "/say-my-name/app/",
  },
  routes: {
    "/": "public",
    "/say-my-name": "protected",
  },
});

test.case("client groups use longest segment prefix", assert => {
  const groups = configured();
  assert(groups.resolve("/about").name).equals("public");
  assert(groups.resolve("/say-my-name").name).equals("protected");
  assert(groups.resolve("/say-my-name/profile").name).equals("protected");
  assert(groups.resolve("/say-my-names").name).equals("public");
  assert(groups.resolve_asset("/app-123.js").name).equals("public");
  assert(groups.resolve_asset("/say-my-name/app/app-123.js").name)
    .equals("protected");
});

test.case("client groups default without configuration", assert => {
  const groups = new ClientGroups();
  assert(groups.values).equals([{ name: "default", prefix: "/" }]);
  assert(groups.resolve("/anything").name).equals("default");
});

test.case("client groups reject unknown assignments", assert => {
  assert(() => new ClientGroups({
    groups: { public: "/" },
    routes: { "/": "missing" },
  })).throws(Code.config_client_group_unknown);
});

test.case("client groups reject normalized route conflicts", assert => {
  assert(() => new ClientGroups({
    groups: { public: "/" },
    routes: { "/": "public", "/admin": "public", "/admin/": "public" },
  })).throws(Code.config_client_group_route_conflict);
});

test.case("client groups require a default mapping", assert => {
  assert(() => new ClientGroups({
    groups: { protected: "/protected/" },
    routes: { "/protected": "protected" },
  })).throws(Code.config_client_group_default_missing);
});

test.case("client groups reject duplicate asset prefixes", assert => {
  assert(() => new ClientGroups({
    groups: {
      first: "/assets",
      second: "/assets/",
    },
    routes: { "/": "first" },
  })).throws(Code.config_client_group_prefix_conflict);
});

test.case("client groups reject nested non-root asset prefixes", assert => {
  assert(() => new ClientGroups({
    groups: {
      first: "/admin/",
      second: "/admin/app/",
    },
    routes: { "/": "first", "/admin": "second" },
  })).throws(Code.config_client_group_prefix_conflict);
});

test.case("unowned build assets fall back to the default group", assert => {
  const groups = new ClientGroups({
    groups: { public: "/public/app/" },
    routes: { "/": "public" },
  });
  assert(groups.resolve_asset("/server-stamp.js").name).equals("public");
});
