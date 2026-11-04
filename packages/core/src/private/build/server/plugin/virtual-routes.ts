import type BuildApp from "#build/App";
import canonical from "#route/canonical";
import FileRouter from "#route/FileRouter";
import E from "#route/file-router-errors";
import group from "#route/group";
import type { FileInfo } from "@rcompat/fs";
import type { Plugin } from "esbuild";

function is_hook_file(p: string) {
  const basename = canonical(p.split("/").at(-1) ?? p);
  return basename === "+hook" || basename.startsWith("+hook.");
}

function plugin_server_virtual_routes(app: BuildApp): Plugin {
  const route_extensions = app.extensions("backend");
  const frontend_extensions = app.extensions("frontend");
  const extension_pattern = new RegExp(
    `(${route_extensions.map(e => e.replace(".", "\\.")).join("|")})$`,
  );

  function is_route_file(f: FileInfo) {
    return !f.name.endsWith("~") &&
      !f.name.startsWith(".") &&
      !f.name.startsWith("-") &&
      !frontend_extensions.some(ext => f.path.endsWith(ext)) &&
      extension_pattern.test(f.path);
  }

  return {
    name: "primate/server/virtual/routes",
    setup(build) {
      const routes_path = app.path.routes;

      build.onResolve({ filter: /^app:routes$/ }, () => {
        return { path: "routes-virtual", namespace: "primate-routes" };
      });

      build.onLoad({ filter: /.*/, namespace: "primate-routes" }, async () => {
        const route_files = await routes_path.files({
          filter: is_route_file,
          recursive: true,
        });

        const entries = route_files.map(file => ({
          path: app.basename(file, routes_path),
          source: file.relativeTo(routes_path).replaceAll("\\", "/"),
        }));
        // Scoped specials are not URL endpoints: retain their group directory
        // in the identity, so root/group/sibling bindings can coexist.
        const identities = Map.groupBy(entries, entry =>
          entry.path.split("/").at(-1)?.startsWith("+") === true
            ? group.special_id(entry.path)
            : group.route_id(entry.path));
        for (const [route, duplicates] of [...identities].toSorted()) {
          if (duplicates.length > 1) {
            throw E.route_collision(route,
              duplicates.map(({ source }) => source).toSorted());
          }
        }
        // Validate before imports select the first matching extension.
        FileRouter.init({
          extensions: route_extensions,
          specials: {
            error: { recursive: false },
            layout: { recursive: true },
            hook: { recursive: true },
          },
        }, entries.map(entry => entry.path),
        entries.map(entry => entry.source));

        const contents = `
          ${route_files.map((file, i) => {
          const path = app.basename(file, app.path.routes);
          return `import route${i} from "app:route/${path}";`;
        }).join("\n")}
          const routes = [];
          ${route_files.map((file, i) => {
          const path = app.basename(file, app.path.routes);
          const validate = is_hook_file(path)
            ? ""
            : `if (typeof route${i} === "function") {
                 throw new Error(
                   "${path}: hook functions may only be used inside +hook files"
                 );
               }`;
          return `${validate}
            routes.push([${JSON.stringify(path)}, route${i},
              ${JSON.stringify(file.relativeTo(app.path.routes))}]);`;
        }).join("\n")}
          export default routes;
        `;

        const watchDirs = (await app.path.routes.dirs({
          recursive: true,
        })).map(f => f.toString());

        return {
          contents,
          loader: "js",
          resolveDir: app.root.path,
          watchDirs,
          watchFiles: route_files.map(f => f.path),
        };
      });
    },
  };
}

export default plugin_server_virtual_routes;
