import type BuildApp from "#build/App";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import type { Plugin } from "esbuild";

export default function plugin_server_frontend(app: BuildApp): Plugin {
  const frontend_extensions = app.extensions("frontend");
  const filter = new RegExp(
    `(${frontend_extensions.map(e => e.replace(".", "\\.")).join("|")})$`,
  );
  return {
    name: "primate/server/frontend",
    setup(build) {
      if (frontend_extensions.length === 0) return;
      let generation = 0;
      build.onStart(() => {
        generation++;
      });
      build.onLoad({ filter, namespace: "file" }, async args => {
        const file = fs.ref(args.path);
        const loader = app.load(file);
        if (is.undefined(loader)) return null;

        const output = await loader.onLoad(file, {
          build: { generation, id: app.id },
        });

        return {
          contents: is.string(output) ? output : output.contents,
          errors: is.string(output)
            ? []
            : output.errors?.map(text => ({ text })),
          loader: "js",
          resolveDir: file.directory.path,
          watchDirs: is.string(output) ? [] : output.watchDirs,
          watchFiles: is.string(output) ? [] : output.watchFiles,
        };
      });
    },
  };
}
