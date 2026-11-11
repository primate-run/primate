import assets from "#client/assets";
import hydration from "#client/hydration";
import modules from "#client/modules";
import root from "#client/root";
import start from "#client/start";
import client from "#route/client";
import is from "@rcompat/is";
import test from "@rcompat/test";

async function with_document<T>(
  text: string | undefined,
  run: (set_text: (next: string) => void) => Promise<T> | T,
) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  let content = text;
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      getElementById(id: string) {
        return id === "hydration" && is.defined(content)
          ? { textContent: content }
          : null;
      },
    },
  });
  try {
    return await run(next => { content = next; });
  } finally {
    if (is.defined(previous)) {
      Object.defineProperty(globalThis, "document", previous);
    } else {
      Reflect.deleteProperty(globalThis, "document");
    }
  }
}

test.case("route stubs and startup share one parsed hydration document",
  async assert => {
    const data = {
      assets: [], frontend: "demo", group: "admin", modules: {},
      partition: "default", routes: {
        "/first": { get: {}, post: { contentType: "application/json" } },
        "/second": { put: { contentType: "text/plain" } },
      }, view: "Home",
    };
    const parse = JSON.parse;
    const original = {
      initial: assets.initial,
      group: root.group,
      modules: modules.get(),
      partition: root.partition,
      register: root.register,
    };
    let parses = 0;
    let mounts = 0;
    let initial = 0;
    let registered = "";
    JSON.parse = (text, reviver) => {
      parses++;
      return parse(text, reviver);
    };
    assets.initial = async () => { initial++; };
    root.group = value => { assert(value).equals("admin"); };
    root.partition = value => {
      assert(value).equals("default");
      return "default";
    };
    root.register = (name, _mount) => { registered = name; };

    try {
      await with_document(JSON.stringify(data), async set_text => {
        const first = client.hydrate<{
          get: () => unknown;
          post: { contentType?: string };
        }>("/first");
        const second = client.hydrate<{
          put: { contentType?: string };
        }>("/second");
        assert(typeof first.get).equals("function");
        assert(first.post.contentType).equals("application/json");
        assert(second.put.contentType).equals("text/plain");
        assert(parses).equals(1);

        await start("default", {
          demo: { mount(view, received) {
            assert(view).equals("Home");
            assert(received.routes).equals(data.routes);
            mounts++;
          } },
        });
        assert(registered).equals("default");
        assert(initial).equals(1);
        assert(mounts).equals(1);
        assert(modules.get()).equals(data.modules);
        assert(parses).equals(1);

        set_text("not valid JSON");
        assert(Object.keys(client.hydrate("/third"))).equals([]);
        assert(parses).equals(1);
      });
    } finally {
      JSON.parse = parse;
      assets.initial = original.initial;
      modules.set(original.modules);
      root.group = original.group;
      root.partition = original.partition;
      root.register = original.register;
    }
  });

test.case("missing hydration keeps CSR-only routes and startup empty",
  async assert => {
    const original = root.register;
    let registered = "";
    root.register = (name, _mount) => { registered = name; };
    try {
      await with_document(undefined, async set_text => {
        assert(Object.keys(client.hydrate("/first"))).equals([]);
        await start("default", {});
        assert(registered).equals("default");
        set_text('{"routes":{"/first":{"get":{}}}}');
        assert(Object.keys(client.hydrate("/first"))).equals([]);
      });
    } finally {
      root.register = original;
    }
  });

test.case("startup can parse before generated route stubs", async assert => {
  const original = root.register;
  const parse = JSON.parse;
  let parses = 0;
  JSON.parse = (text, reviver) => {
    parses++;
    return parse(text, reviver);
  };
  root.register = () => {};
  try {
    await with_document('{"partition":"other","routes":{"/first":'
      + '{"get":{}}}}', async () => {
      await start("default", {});
      assert(typeof (client.hydrate<{ get: () => unknown }>("/first")).get)
        .equals("function");
      assert(parses).equals(1);
    });
  } finally {
    JSON.parse = parse;
    root.register = original;
  }
});

test.case("malformed hydration fails once per document", async assert => {
  const parse = JSON.parse;
  let parses = 0;
  JSON.parse = (text, reviver) => {
    parses++;
    return parse(text, reviver);
  };
  try {
    await with_document("{", async () => {
      let first: unknown;
      try {
        client.hydrate("/first");
      } catch (error) {
        first = error;
      }
      assert(first instanceof SyntaxError).true();
      let startup_error: unknown;
      try {
        await start("default", {});
      } catch (error) {
        startup_error = error;
      }
      assert(startup_error).equals(first);
      assert(parses).equals(1);
    });
    await with_document('{"routes":{"/first":{"get":{}}}}', () => {
      assert(typeof (client.hydrate<{ get: () => unknown }>("/first")).get)
        .equals("function");
      assert(parses).equals(2);
    });
  } finally {
    JSON.parse = parse;
  }
});

test.case("partitioned startup does not mount a different partition",
  async assert => {
    const original = root.register;
    let mounts = 0;
    root.register = () => {};
    try {
      await with_document('{"partition":"admin","routes":{}}', async () => {
        await start("default", {
          demo: { mount() { mounts++; } },
        });
        assert(hydration.read()?.partition).equals("admin");
        assert(mounts).equals(0);
      });
    } finally {
      root.register = original;
    }
  });
