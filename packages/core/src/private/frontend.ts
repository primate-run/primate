import type App from "#App";
import type BuildApp from "#build/App";
import client_app_asset from "#client-app-asset";
import type ClientData from "#client/Data";
import type Render from "#client/Render";
import type ServerData from "#client/ServerData";
import type ServerView from "#client/ServerView";
import type View from "#client/View";
import type ViewOptions from "#client/ViewOptions";
import E from "#errors";
import html_safe_json from "#html-safe-json";
import inline from "#inline";
import location from "#location";
import type Mode from "#Mode";
import type Module from "#Module";
import type RequestFacade from "#request/RequestFacade";
import { observed } from "#request/observed";
import type ResponseFunction from "#response/ResponseFunction";
import type ServeApp from "#serve/App";
import hash from "@rcompat/crypto/hash";
import fn from "@rcompat/fn";
import type { FileRef } from "@rcompat/fs";
import fs from "@rcompat/fs";
import http from "@rcompat/http";
import type { Dict, MaybePromise, Unpack } from "@rcompat/type";
import type { ObjectType } from "pema";
import p from "pema";

export type { Module };

const base_schema = p({
  extensions: p.array(p.string).optional(),
  csr: p.boolean.default(true),
  ssr: p.boolean.optional(),
});

export function frontend_ssr(
  configured: boolean | undefined,
  mode: Mode,
  client: boolean,
  csr: boolean,
) {
  return configured ?? (mode !== "development" || !client || !csr);
}

type C = typeof base_schema.Complement;
type Options<E extends C> = typeof base_schema.infer & E["infer"];
type On<A, E extends C> = (app: A, options: Options<E>) => MaybePromise<void>;

export interface Init<
  S = ServerView,
  E extends C = ObjectType<never>> {
  name: string;
  extensions: string[];
  layouts: boolean;
  client: boolean;
  conditions?: string[];
  render?: Render<S>;
  root?: {
    create: (depth: number) => string;
  };
  compile?: {
    client?: (
      text: string,
      file: FileRef,
      root: boolean,
      hydrate: boolean,
      partition: string,
    ) =>
      MaybePromise<{ css?: null | string; js: string }>;
    server?: (text: string, file: FileRef) => MaybePromise<string>;
  };
  css?: {
    filter: RegExp;
  };
  transform?: (input: {
    body: string;
    head: string;
    headers: Dict<string>;
    app: ServeApp;
    options: ViewOptions;
    request: RequestFacade;
  }) => MaybePromise<{
    body: string;
    head?: string;
    headers?: Dict<string>;
    partial?: boolean;
  }>;
  schema?: E;
  onInit?: On<App, E>;
  onBuild?: On<BuildApp, E>;
  onServe?: On<ServeApp, E>;
}

type Layout = (
  app: ServeApp,
  transfer: Dict,
  request: RequestFacade,
) => MaybePromise<View>;

export default function frontend_module<
  S = ServerView,
  E extends C = ObjectType<never>,
>(init: Init<S, E>) {
  const _render: Render<S> = init.render ?? (async (view, props) =>
    ({ body: await (view as ServerView)(props) }));
  const rootname = `root_${init.name}`;
  const module_name = init.name;
  const conditions = init.conditions ?? [];
  const schema = base_schema.extend(init.schema ?? {} as E);

  async function normalize(path: string) {
    const extension = init.extensions.find(extension => path.endsWith(extension))
      ?? fs.ref(path).fullExtension;
    const basename = path.slice(0, -extension.length);
    return `p_${await hash(`${basename}.${module_name}`)}`;
  }

  type MergedInput<I extends C> = I extends ObjectType<never>
    ? typeof base_schema.input
    : Unpack<typeof base_schema.input & I["input"]>;

  return (input?: MergedInput<E>): Module => {
    const options = schema.parse(input);
    const csr = options.csr;
    const extensions = options.extensions ?? init.extensions;
    let mode: Mode = "development";

    function ssr() {
      return frontend_ssr(options.ssr, mode, init.client, csr);
    }

    function load(name: string, props: Dict, app: ServeApp) {
      if (!ssr()) return { view: null, name, props };
      const view = app.views.get(name) as ServerView;
      return { view, name, props };
    }

    async function render(
      server: ServerData<S>,
      client: ClientData,
      app: ServeApp,
      partition: string,
    ) {
      const { body, head = "", headers = {} } = ssr()
        ? await _render(server.view, server.props, { partition })
        : { body: "", head: "" };

      if (!init.client) {
        if (app.mode === "development") {
          const asset = app.assets.find(candidate =>
            client_app_asset(candidate, partition));
          if (asset === undefined) throw E.frontend_missing_app_js();
          const app_script = `<script type="module" src="${asset.src}"></script>`;
          return { body, head: head.concat(app_script), headers };
        }
        return { body, head, headers };
      }

      const interactive = !ssr() || csr;

      if (!interactive) return { body, head, headers };

      const app_asset = app.assets.find(candidate =>
        client_app_asset(candidate, partition));

      if (app_asset === undefined) throw E.frontend_missing_app_js();

      const app_script = `<script type="module" src="${app_asset.src}"></script>`;
      const props = html_safe_json(client);
      const hydrated = await inline(props, http.MIME.APPLICATION_JSON, "hydration");
      const script_src = [hydrated.integrity];

      return {
        body,
        head: head.concat(app_script, hydrated.head),
        headers: app.headers({ "script-src": script_src }),
      };
    }

    function respond(
      view: string,
      props: Dict = {},
      options: ViewOptions = {},
    ): ResponseFunction {
      return async (app, { as_layout, layouts = [] } = {}, request) => {
        if (as_layout) return load(view, props, app);
        const partition = app.client_partitions.resolve(request.url.pathname).name;
        const views = (await fn.async.map(layouts as Layout[], layout =>
          Promise.resolve(layout(app, { as_layout: true }, request))))
          // set the actual page as the last view
          .concat(load(view, props, app));

        const $request = request.toJSON();
        const $props = init.layouts
          ? {
            views: await fn.async.map(views, ({ name }) => normalize(name)),
            props: views.map(c => c.props),
            request: $request,
          }
          : { props, request: $request };
        const client: ClientData = {
          assets: app.client_assets(
            partition,
            options.template,
            Object.keys(options.placeholders ?? {}),
          ),
          frontend: init.name,
          partition,
          view: init.layouts ? "root" : await normalize(view),
          csr,
          ssr: ssr(),
          mode: app.mode,
          ...$props,
        };

        if (csr && request.headers.try("Accept") === http.MIME.APPLICATION_JSON) {
          const json_body = JSON.stringify(client);
          return new Response(json_body, {
            headers: {
              ...app.headers(),
              "Content-Type": http.MIME.APPLICATION_JSON,
              "Content-Length": String(app.body_length(json_body)),
              "Cache-Control": "no-store",
              "Primate-Response": "view",
            },
            status: options.status ?? http.Status.OK,
          });
        }
        if (!ssr()) {
          const { head } = await render({ view: null as any, props: {} },
            client,
            app,
            partition);
          return app.view({ body: "<div id=\"app\"></div>", head, ...options, partition });
        }
        try {
          const server = init.layouts
            ? {
              view: app.views.get(rootname) as S,
              props: {
                views: views.map(c => c.view),
                props: views.map(c => c.props),
                request: $request,
              },
            }
            : {
              view: app.views.get(view) as S,
              props,
              request: $request,
            };

          const base = await render(server, client, app, partition);

          const {
            body,
            head = base.head,
            headers = base.headers,
            partial = options.partial,
          } =
            await init.transform?.({ ...base, app, options, request })
            ?? { ...base, partial: undefined };

          return app.view({ body, head, headers, partial, ...options, partition });
        } catch (error) {
          throw observed(
            E.view_error(`${location.views}/${view}`, error as Error),
            error,
          );
        }
      };
    };

    return {
      name: module_name,

      setup({ onInit, onBuild, onServe }) {
        onInit(async app => {
          await init.onInit?.(app, options as Options<E>);
          mode = app.mode;
        });

        onBuild(async app => {
          await init.onBuild?.(app, options as Options<E>);

          const build_ssr = frontend_ssr(
            options.ssr,
            app.mode,
            init.client,
            csr,
          );
          const compile_server = init.compile?.server;
          const compile_client = init.compile?.client;

          app.register(module_name, {
            type: "frontend",
            extensions: [...extensions],
            client: init.client,
            async onLoad(file) {
              if (!build_ssr) return "";
              // production: just compile to JS, don't bundle yet
              if (compile_server !== undefined) {
                return await compile_server(await file.text(), file);
              }

              return await file.text();
            },
          });

          // build
          if (init.root !== undefined && compile_server !== undefined) {
            const source = await compile_server(
              init.root.create(app.depth()), fs.ref(`root:${module_name}`));
            app.addRoot(rootname, source);
          }

          // publish
          if (compile_client !== undefined) {
            if (init.client) {
              conditions.forEach(c => app.conditions.add(c));
            }

            app.plugin("client", partition => ({
              name: module_name,
              setup(build) {
                const resolveDir = app.root.path;
                const css_cache = new Map<string, string>();

                if (init.root !== undefined) {
                  const root = init.root;
                  const filter = new RegExp(`^${module_name}:root`);

                  build.onResolve({ filter }, ({ path }) => {
                    return { namespace: `${module_name}`, path };
                  });
                  build.onLoad({ filter }, async () => {
                    const contents = (await compile_client(root.create(
                      app.depth()),
                      fs.ref("/tmp"), true, build_ssr, partition.name)).js;
                    return contents.length > 0 ? {
                      contents,
                      loader: "js",
                      resolveDir,
                    } : null;
                  });
                }

                if (init.css !== undefined) {
                  build.onResolve({ filter: new RegExp(`^${module_name}:css:`) }, args => {
                    return { path: args.path, namespace: `${module_name}-css` };
                  });
                  build.onLoad({ filter: /.*/, namespace: `${module_name}-css` }, args => {
                    const contents = css_cache.get(args.path);
                    return contents ? { contents, loader: "css" } : null;
                  });
                }

                const views_filter = new RegExp(`^${module_name}:views`);
                const views_base = app.root.join(location.views);
                const pages_base = app.root.join(location.routes);

                build.onResolve({ filter: views_filter }, ({ path }) => {
                  return { namespace: `${module_name}`, path };
                });
                build.onLoad({ filter: views_filter }, async () => {
                  const views = await views_base.files({
                    recursive: true,
                    filter: c => extensions.some(ext => c.path.endsWith(ext)),
                  });
                  const all_pages = await pages_base.files({
                    recursive: true,
                    filter: c => extensions.some(ext => c.path.endsWith(ext)),
                  });
                  const own_pages = all_pages.filter(page => {
                    const key = `/${app.basename(page, pages_base)}`;
                    return !key.endsWith("/+layout")
                      && key !== "/+layout"
                      && app.client_partitions.resolve(key).name === partition.name;
                  });
                  const pages = all_pages.filter(page => {
                    const key = `/${app.basename(page, pages_base)}`;
                    if (!key.endsWith("/+layout") && key !== "/+layout") {
                      return own_pages.includes(page);
                    }
                    const directory = page.directory.debase(pages_base).path
                      .replaceAll("\\", "/")
                      .replace(/^\//u, "");
                    return own_pages.some(own => directory === ""
                      || own.debase(pages_base).path
                        .replaceAll("\\", "/")
                        .startsWith(`/${directory}/`));
                  });
                  let contents = "";
                  for (const view of views) {
                    const { path } = view.debase(views_base, "/");

                    contents += `export { default as ${await normalize(path)} }
                      from "view:${path}";\n`;
                  }
                  for (const page of pages) {
                    const { path } = page.debase(pages_base, "/");

                    contents += `export { default as ${await normalize(`$page/${path}`)} }
                      from "page:${path}";\n`;
                  }
                  return {
                    contents,
                    resolveDir: app.root.path,
                    watchDirs: [views_base.path, pages_base.path],
                    watchFiles: views.map(view => view.path).concat(pages.map(page => page.path)),
                  };
                });

                const filter = new RegExp(`(${extensions.map(e =>
                  e.replace(".", "\\.")).join("|")})$`);

                build.onLoad({ filter }, async args => {
                  if (args.namespace !== "file") return null;

                  const file = fs.ref(args.path);
                  // compile file to JavaScript and potentially CSS
                  const compiled = await compile_client(await file.text(), file
                    , false, build_ssr, partition.name);
                  let contents = compiled.js;

                  if (init.css !== undefined
                    && compiled.css !== null
                    && compiled.css !== undefined
                    && compiled.css !== "") {
                    const css_path = `${module_name}:css:${args.path}`;
                    css_cache.set(css_path, compiled.css);
                    contents += `\nimport "${css_path}";`;
                  }

                  return { contents };
                });
              },
            }));
          }
        });

        onServe(async app => {
          await init.onServe?.(app, options as Options<E>);

          extensions.forEach(extension => app.frontend(extension, respond));
        });
      },
    };
  };
}
