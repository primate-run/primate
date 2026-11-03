import ClientPartitions from "#client/Partitions";
import config from "#config/index";
import errors from "#errors";
import test from "@rcompat/test";

const Code = errors.Code;

const typecheck = (_: () => void) => {};

typecheck(() => {
  config({
    client: {
      partitions: { public: "/" },
      routes: {
        // @ts-expect-error route values must name a configured partition
        "/": "missing",
      },
    },
  });

  config({
    client: {
      // @ts-expect-error client.groups was renamed to client.partitions
      groups: { public: "/" },
      routes: { "/": "public" },
    },
  });
});

test.case("client.groups reports the 0.42 rename", assert => {
  assert(() => config({
    client: {
      groups: { public: "/" },
      routes: { "/": "public" },
    },
  } as any)).throws(Code.config_client_groups_removed);
});

const configured = () => new ClientPartitions({
  partitions: {
    public: "/",
    protected: "/say-my-name/app/",
  },
  routes: {
    "/": "public",
    "/say-my-name": "protected",
  },
});

test.case("client partitions use longest segment prefix", assert => {
  const partitions = configured();
  assert(partitions.resolve("/about").name).equals("public");
  assert(partitions.resolve("/say-my-name").name).equals("protected");
  assert(partitions.resolve("/say-my-name/profile").name).equals("protected");
  assert(partitions.resolve("/say-my-names").name).equals("public");
  assert(partitions.resolve_asset("/app-123.js").name).equals("public");
  assert(partitions.resolve_asset("/say-my-name/app/app-123.js").name)
    .equals("protected");
});

test.case("client partitions default without configuration", assert => {
  const partitions = new ClientPartitions();
  assert(partitions.values).equals([{ name: "default", prefix: "/" }]);
  assert(partitions.resolve("/anything").name).equals("default");
});

test.case("client partitions reject unknown assignments", assert => {
  assert(() => new ClientPartitions({
    partitions: { public: "/" },
    routes: { "/": "missing" },
  })).throws(Code.config_client_partition_unknown);
});

test.case("client partitions reject normalized route conflicts", assert => {
  assert(() => new ClientPartitions({
    partitions: { public: "/" },
    routes: { "/": "public", "/admin": "public", "/admin/": "public" },
  })).throws(Code.config_client_partition_route_conflict);
});

test.case("client partitions require a default mapping", assert => {
  assert(() => new ClientPartitions({
    partitions: { protected: "/protected/" },
    routes: { "/protected": "protected" },
  })).throws(Code.config_client_partition_default_missing);
});

test.case("client partitions reject duplicate asset prefixes", assert => {
  assert(() => new ClientPartitions({
    partitions: {
      first: "/assets",
      second: "/assets/",
    },
    routes: { "/": "first" },
  })).throws(Code.config_client_partition_prefix_conflict);
});

test.case("client partitions reject nested non-root asset prefixes", assert => {
  assert(() => new ClientPartitions({
    partitions: {
      first: "/admin/",
      second: "/admin/app/",
    },
    routes: { "/": "first", "/admin": "second" },
  })).throws(Code.config_client_partition_prefix_conflict);
});

test.case("unowned build assets fall back to the default partition", assert => {
  const partitions = new ClientPartitions({
    partitions: { public: "/public/app/" },
    routes: { "/": "public" },
  });
  assert(partitions.resolve_asset("/server-stamp.js").name).equals("public");
});
