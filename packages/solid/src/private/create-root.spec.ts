import create_root from "#create-root";
import { build, type Plugin } from "esbuild";
import test from "@rcompat/test";

const dependencies = ["solid-js", "@primate/solid"];
const isolated_app: Plugin = {
  name: "isolated-app",
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, args => {
      const declared = dependencies.some(dependency =>
        args.path === dependency || args.path.startsWith(`${dependency}/`));
      return declared
        ? { path: args.path, external: true }
        : {
          errors: [{ text: `undeclared application dependency: ${args.path}` }],
        };
    });
  },
};

test.case("generated roots have only declared dependencies", async assert => {
  const result = await build({
    bundle: true,
    plugins: [isolated_app],
    stdin: { contents: create_root(1), loader: "jsx" },
    write: false,
  });

  assert(result.errors).equals([]);
});
