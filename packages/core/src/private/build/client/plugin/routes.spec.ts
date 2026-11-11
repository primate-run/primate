import type BuildApp from "#build/App";
import plugin_routes from "#build/client/plugin/routes";
import fs, { type FileRef } from "@rcompat/fs";
import is from "@rcompat/is";
import test from "@rcompat/test";
import { build } from "esbuild";

const fixture = fs.ref(`/tmp/opencode/primate-client-route-${process.pid}`);

test.case("client connector resolves in both layouts", async assert => {
  if (await fixture.exists()) await fixture.remove();
  await fixture.createDirectory();
  const routes = fixture.join("routes");
  await routes.createDirectory();
  await routes.join("handler.ts").write(`
    import server_only from "../server-only";
    import route from "primate/route";
    export default route({
      get: () => server_only(),
      post: route.with(
        { contentType: "application/json" },
        () => server_only(),
      ),
    });
  `);
  await routes.join("other.ts").write(`
    import server_only from "../server-only";
    import route from "primate/route";
    export default route({ get: () => server_only() });
  `);
  await fixture.join("server-only.ts").write(`
    import transitive from "./transitive";
    export default () => \`SERVER_ONLY_MARKER:\${transitive}\`;
  `);
  await fixture.join("transitive.ts").write(
    `export default "TRANSITIVE_SERVER_ONLY_MARKER";`,
  );
  const app = {
    root: fixture,
    path: { routes },
    basename(file: FileRef) {
      return file.bare().relativeTo(routes);
    },
  } as unknown as BuildApp;
  try {
    const outputs: string[] = [];
    const layouts: [string[], string][] = [
      [["@primate/source"], ".ts"],
      [[], ".js"],
    ];
    for (const [conditions, extension] of layouts) {
      const result = await build({
        bundle: true,
        conditions,
        format: "esm",
        metafile: true,
        minify: true,
        platform: "browser",
        plugins: [plugin_routes(app)],
        stdin: {
          contents: `import first from "./routes/handler";
            import second from "./routes/other";
            export { first, second };`,
          resolveDir: fixture.path,
        },
        write: false,
      });
      const output = result.outputFiles![0].text;
      outputs.push(output);
      const inputs = Object.keys(result.metafile!.inputs).join("\n");

      assert(output.includes("SERVER_ONLY_MARKER")).false();
      assert(output.includes("TRANSITIVE_SERVER_ONLY_MARKER")).false();
      assert(inputs.includes("server-only.ts")).false();
      assert(inputs.includes("transitive.ts")).false();
      assert(inputs.includes(`private/route/client${extension}`)).true();
      assert(inputs.includes(`private/route.client${extension}`)).false();
      assert(output.includes("/handler")).true();

      const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
      const parse = JSON.parse;
      const hydration_text = JSON.stringify({ routes: {
        "/handler": {
          get: {}, post: { contentType: "application/json" },
        },
        "/other": { get: { contentType: "text/plain" } },
      } });
      let parses = 0;
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: {
          getElementById: () => ({ textContent: hydration_text }),
        },
      });
      JSON.parse = (text, reviver) => {
        if (text === hydration_text) parses++;
        return parse(text, reviver);
      };
      try {
        const clients = await import(`data:text/javascript,${encodeURIComponent(
          output,
        )}`) as {
          first: { get: unknown; post: { contentType?: string } };
          second: { get: { contentType?: string } };
        };
        assert(typeof clients.first.get).equals("function");
        assert(clients.first.post.contentType).equals("application/json");
        assert(clients.second.get.contentType).equals("text/plain");
        assert(parses).equals(1);
      } finally {
        JSON.parse = parse;
        if (is.defined(previous)) {
          Object.defineProperty(globalThis, "document", previous);
        } else {
          Reflect.deleteProperty(globalThis, "document");
        }
      }
    }

    const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
    const parse = JSON.parse;
    const hydration_text = JSON.stringify({
      routes: { "/handler": { get: {} }, "/other": { get: {} } },
    });
    let parses = 0;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { getElementById: () => ({ textContent: hydration_text }) },
    });
    JSON.parse = (text, reviver) => {
      if (text === hydration_text) parses++;
      return parse(text, reviver);
    };
    try {
      for (const [index, output] of outputs.entries()) {
        const clients = await import(`data:text/javascript,${encodeURIComponent(
          output,
        )}#partition-${index}`) as { first: { get: unknown } };
        assert(typeof clients.first.get).equals("function");
      }
      assert(parses).equals(1);
    } finally {
      JSON.parse = parse;
      if (is.defined(previous)) {
        Object.defineProperty(globalThis, "document", previous);
      } else {
        Reflect.deleteProperty(globalThis, "document");
      }
    }
  } finally {
    await fixture.remove();
  }
});
