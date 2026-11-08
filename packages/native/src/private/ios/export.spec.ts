import type { App } from "@primate/core";
import type { FileRef } from "@rcompat/fs";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import test from "@rcompat/test";
import exporter from "#ios/export";
import type { Fetcher } from "#ios/export";

const page = "<!doctype html><html><body><h1>home</h1></body></html>";

type Route = {
  body: string;
  type: string;
  navigation?: unknown;
};

// stands in for the production server: `Primate-Navigation` requests are what
// the client router asks a page for, everything else is the page itself
function fetcher(routes: Record<string, Route>): Fetcher {
  return async (url, init) => {
    const route = routes[url.pathname];

    if (is.undefined(route)) {
      return new Response("", { status: 404 });
    }

    const navigation = new Headers(init?.headers)
      .get("Primate-Navigation") === "true";

    if (navigation) {
      return is.undefined(route.navigation)
        ? new Response("", { status: 404 })
        : Response.json(route.navigation);
    }

    return new Response(route.body, {
      headers: { "content-type": route.type },
    });
  };
}

const log = { system: () => { } } as unknown as App["log"];

type Fixture = {
  build: FileRef;
  root: FileRef;
};

async function fixture(name: string, routes: string[]): Promise<Fixture> {
  const root = fs.ref("/tmp")
    .join(`primate-native-export-${name}-${process.pid}`);

  if (await root.exists()) {
    await root.remove({ recursive: true });
  }

  await root.createDirectory();
  const build = root.join("build");
  await build.createDirectory();

  // the exported module is imported from `build/server.js`, which needs to be
  // ESM regardless of the directory's place outside a package
  await build.join("package.json").writeJSON({ type: "module" });
  await build.join("server.js").write(`
const routes = ${JSON.stringify(routes)};
const metadata = Object.fromEntries(routes.map(path => {
  const id = path === "/" ? "/index" : path;
  return [id, { get: {} }];
}));
export default {
  url: "http://localhost:8080/",
  route_metadata: metadata,
  stop() {},
};
`);

  return { build, root };
}

function cleanup({ root }: Fixture) {
  return root.remove({ recursive: true });
}

test.case("exports pages but not GET routes answering JSON", async assert => {
  const routes = {
    "/": { body: page, type: "text/html; charset=utf-8", navigation: { x: 1 } },
    "/api/status": {
      body: JSON.stringify({ privateData: "embedded-in-app" }),
      type: "application/json",
    },
  };
  const { build, root } = await fixture("json", Object.keys(routes));
  const directory = build.join("static");

  try {
    await exporter.static_app({ build, root, log, fetcher: fetcher(routes) });

    const index = directory.join("index.html");
    assert(await index.exists()).true();
    assert(await index.text()).equals(page);

    // a JSON endpoint is not a page, so its build-time data stays out of the
    // bundle a user can inspect
    assert(await directory.join("api").exists()).false();
  } finally {
    await cleanup({ build, root });
  }
});

test.case("records navigation payloads for pages only", async assert => {
  const routes = {
    "/": {
      body: page,
      type: "text/html",
      navigation: { props: { home: true } },
    },
    "/api/status": { body: "{}", type: "application/json" },
  };
  const { build, root } = await fixture("navigation", Object.keys(routes));
  const payload = build.join("static", exporter.navigation_file);

  try {
    await exporter.static_app({ build, root, log, fetcher: fetcher(routes) });

    const navigation = await payload.json() as Record<string, unknown>;
    assert(Object.keys(navigation)).equals(["/"]);
    assert(navigation["/"]).equals({ props: { home: true } });
  } finally {
    await cleanup({ build, root });
  }
});

test.case("copies emitted assets, not just scripts", async assert => {
  const routes = {
    "/": {
      body: '<!doctype html><html><body><img src="/logo.png"></body></html>',
      type: "text/html",
    },
  };
  const { build, root } = await fixture("assets", Object.keys(routes));
  const directory = build.join("static");
  const client = build.join("client");
  const app = client.join("app-1a2b3c.js");
  const logo = client.join("logo.png");

  await client.createDirectory();
  await app.write("console.log(1);\n");
  await logo.write(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  await root.join("static").createDirectory();
  await root.join("static").join("robots.txt").write("User-agent: *\n");

  try {
    await exporter.static_app({ build, root, log, fetcher: fetcher(routes) });

    const script = directory.join("app-1a2b3c.js");
    const image = directory.join("logo.png");

    assert(await script.exists()).true();
    assert(await script.text()).equals("console.log(1);\n");
    // an image is neither a script, a style, nor a font, but the page needs it
    assert(await image.exists()).true();
    assert(Array.from(await image.bytes())).equals([0x89, 0x50, 0x4e, 0x47]);
    // the project's static files are served as well, and win on a conflict
    assert(await directory.join("robots.txt").text()).equals("User-agent: *\n");
  } finally {
    await cleanup({ build, root });
  }
});

test.case("throws a coded error when the server is unbuilt",
  async assert => {
    const { build, root } = await fixture("unbuilt", []);
    const missing = root.join("missing");

    try {
      const failure = async () => exporter.static_app({
        build: missing, root, log, fetcher: fetcher({}),
      });

      await assert(failure).throws("unbuilt");
    } finally {
      await cleanup({ build, root });
    }
  });
