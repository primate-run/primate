import type App from "#App";
import type BuildApp from "#build/App";
import client_app_asset from "#client-app-asset";
import type ClientData from "#client/Data";
import type Render from "#client/Render";
import type ServerData from "#client/ServerData";
import type ServerView from "#client/ServerView";
import type View from "#client/View";
import type ViewOptions from "#client/ViewOptions";
import type ContextData from "#i18n/ContextData";
import E from "#errors";
import sha256 from "#sha256";
import merge_headers from "#headers";
import html_safe_json from "#html-safe-json";
import inline from "#inline";
import location from "#location";
import type Mode from "#Mode";
import type Module from "#Module";
import type RequestFacade from "#request/RequestFacade";
import observed from "#request/observed";
import group from "#route/group";
import deferred from "#response/deferred";
import type ResponseFunction from "#response/ResponseFunction";
import type ServeApp from "#serve/App";
import fn from "@rcompat/fn";
import type { FileRef } from "@rcompat/fs";
import fs from "@rcompat/fs";
import http from "@rcompat/http";
import type { Dict, MaybePromise, Unpack } from "@rcompat/type";
import type { ObjectType } from "pema";
import p from "pema";
import is from "@rcompat/is";

export type { Module };

const base_schema = p({
  extensions: p.array(p.string).optional(),
  csr: p.boolean.default(true),
  ssr: p.boolean.optional(),
});

function frontend_ssr(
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

function frontend_module<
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
    const extension = init.extensions.find(candidate =>
      path.endsWith(candidate))
      ?? fs.ref(path).fullExtension;
    const basename = path.slice(0, -extension.length);
    return `p_${await sha256(`${basename}.${module_name}`)}`;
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
      return frontend_module.ssr(options.ssr, mode, init.client, csr);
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
        ? await _render(server.view, server.props, { csr, partition })
        : { body: "", head: "" };

      if (!init.client) {
        if (app.mode === "development") {
          const asset = app.assets.find(candidate =>
            client_app_asset(candidate, partition));
          if (is.undefined(asset)) throw E.frontend_missing_app_js();
          const app_script = `<script type="module" `
            + `src="${asset.src}"></script>`;
          return { body, head: head.concat(app_script), headers };
        }
        return { body, head, headers };
      }

      const interactive = !ssr() || csr;

      if (!interactive) return { body, head, headers };

      const app_asset = app.assets.find(candidate =>
        client_app_asset(candidate, partition));

        if (is.undefined(app_asset)) throw E.frontend_missing_app_js();

        const group_scripts = client.assets
          .filter(asset => asset.type === "js"
            && asset.entrypoint?.startsWith("group-") === true)
          .map(asset => `<script type="module" src="${asset.src}"></script>`)
          .join("");
        const app_script = `<script type="module" `
          + `src="${app_asset.src}"></script>`;
      const props = html_safe_json(client);
      const hydrated = await inline(
        props,
        http.MIME.APPLICATION_JSON,
        "hydration",
      );
      const script_src = [hydrated.integrity];

      return {
          body,
          head: head.concat(group_scripts, app_script, hydrated.head),
        headers: app.headers({ "script-src": script_src }),
      };
    }

    function respond(
      view: string,
      props: Dict = {},
      view_options: ViewOptions = {},
    ): ResponseFunction {
      return async (app, transfer = {}, request) => {
        const { as_layout, layouts = [], route } = transfer;
        if (as_layout === true) return load(view, props, app);
        const partition = app.client_partitions
          .resolve(request.url.pathname).name;
        const route_group_name = is.string(route)
          ? group.route_group(route)
          : undefined;
        const loaded = (await fn.async.map(layouts as Layout[], layout =>
          Promise.resolve(layout(app, { as_layout: true }, request))))
          // set the actual page as the last view
          .concat(load(view, props, app));

        const navigation = csr
          && request.headers.try("Accept") === http.MIME.APPLICATION_JSON;
        const prepared = navigation
          ? deferred.split_views(loaded)
          : { pending: [], views: await deferred.resolve_views(loaded) };
        const views = prepared.views;

        const $request = request.toJSON();
        const i18n = request.context.try<ContextData>("i18n");
        const $props = init.layouts
          ? {
            views: await fn.async.map(views, ({ name }) => normalize(name)),
            props: deferred.props(views, true),
            request: $request,
          }
          : { props: deferred.props(views, false), request: $request };
        const client: ClientData = {
          assets: app.client_assets(
            partition,
            route_group_name,
            view_options.template,
            Object.keys(view_options.placeholders ?? {}),
          ),
          ...navigation ? {} : { routes: app.route_metadata },
          frontend: init.name,
          ...is.undefined(route_group_name)
            ? {}
            : { group: route_group_name },
          modules: {
            ...is.undefined(i18n) ? {} : {
              i18n: { locale: i18n.locale },
            },
          },
          partition,
          view: init.layouts ? "root" : await normalize(view),
          csr,
          ssr: ssr(),
          mode: app.mode,
          ...$props,
        };

        if (navigation) {
          const headers = merge_headers(
            app.headers(),
            view_options.headers,
            {
              "Cache-Control": "no-store",
              "Primate-Response": "view",
            },
          );
          if (prepared.pending.length > 0) {
            return deferred.stream(client, prepared.pending, {
              headers: merge_headers(headers, {
                "Content-Type": deferred.MIME,
              }),
              status: view_options.status ?? http.Status.OK,
            });
          }
          const json_body = JSON.stringify(client);
          return new Response(json_body, {
            headers: merge_headers(headers, {
              "Content-Type": http.MIME.APPLICATION_JSON,
              "Content-Length": String(app.body_length(json_body)),
            }),
            status: view_options.status ?? http.Status.OK,
          });
        }
        if (!ssr()) {
          const { head } = await render({ view: null as any, props: {} },
            client,
            app,
            partition);
          return app.view({
            body: "<div id=\"app\"></div>",
            head,
            ...view_options,
            group: route_group_name,
            partition,
          });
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
              props: views[0]!.props,
              request: $request,
            };

          const base = await render(server, client, app, partition);

          const {
            body,
            head = base.head,
            headers = base.headers,
            partial = view_options.partial,
          } =
            await init.transform?.({
              ...base,
              app,
              options: view_options,
              request,
            })
            ?? { ...base, partial: undefined };

          return app.view({
            body,
            head,
            headers,
            partial,
            ...view_options,
            group: route_group_name,
            partition,
          });
        } catch (error) {
          throw observed.retain(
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

          const build_ssr = frontend_module.ssr(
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
              if (is.defined(compile_server)) {
                return await compile_server(await file.text(), file);
              }

              return await file.text();
            },
          });

          // build
          if (is.defined(init.root) && is.defined(compile_server)) {
            const source = await compile_server(
              init.root.create(app.depth()), fs.ref(`root:${module_name}`));
            app.addRoot(rootname, source);
          }

          // publish
          if (is.defined(compile_client)) {
            if (init.client) {
              conditions.forEach(c => app.conditions.add(c));
            }

            app.plugin("client", partition => ({
              name: module_name,
              setup(build) {
                const resolveDir = app.root.path;
                const css_cache = new Map<string, string>();

                if (is.defined(init.root)) {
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

                if (is.defined(init.css)) {
                  build.onResolve({
                    filter: new RegExp(`^${module_name}:css:`),
                  }, args => {
                    return { path: args.path, namespace: `${module_name}-css` };
                  });
                  build.onLoad({
                    filter: /.*/,
                    namespace: `${module_name}-css`,
                  }, args => {
                    const contents = css_cache.get(args.path);
                    return is.defined(contents) && contents.length > 0
                      ? { contents, loader: "css" }
                      : null;
                  });
                }

                const views_filter = new RegExp(`^${module_name}:views$`);
                const groups_filter = new RegExp(`^${module_name}:group:`);
                const views_base = app.root.join(location.views);
                const pages_base = app.root.join(location.routes);
                const registry_key = [
                  "__primate",
                  module_name,
                  "views",
                  partition.name,
                ].join("_");

                build.onResolve({ filter: views_filter }, ({ path }) => {
                  return { namespace: `${module_name}`, path };
                });
                build.onResolve({ filter: groups_filter }, ({ path }) => ({
                  namespace: `${module_name}-group`,
                  path: path.slice(`${module_name}:group:`.length),
                }));

                async function route_pages(route_group_name?: string) {
                  const all_pages = await pages_base.files({
                    recursive: true,
                    filter: c => extensions.some(ext => c.path.endsWith(ext)),
                  });
                  const own_pages = all_pages.filter(page => {
                    const relative = app.basename(page, pages_base);
                    const key = `/${group.route_path(relative)}`;
                    return !key.endsWith("/+layout")
                      && key !== "/+layout"
                      && group.route_group(relative) === route_group_name
                      && app.client_partitions.resolve(key).name
                        === partition.name;
                  });
                  return all_pages.filter(page => {
                    const key = `/${app.basename(page, pages_base)}`;
                    if (!key.endsWith("/+layout") && key !== "/+layout") {
                      return own_pages.includes(page);
                    }
                    const directory = page.directory.relativeTo(pages_base)
                      .replaceAll("\\", "/")
                      .replace(/^\//u, "");
                    return own_pages.some(own => directory === "."
                      || own.relativeTo(pages_base)
                        .replaceAll("\\", "/")
                        .startsWith(`${directory}/`));
                  });
                }

                async function group_registry(files: FileRef[]) {
                  let contents = "";
                  const entries: string[] = [];
                  for (const [index, page] of files.entries()) {
                    const path = page.relativeTo(pages_base);
                    const name = await normalize(`$page/${path}`);
                    contents += `import component${index} `
                      + `from "page:${path}";\n`;
                    entries.push(`${JSON.stringify(name)}: component${index}`);
                  }
                  contents += `
                    const key = ${JSON.stringify(registry_key)};
                    const registry = globalThis[key] ??= {};
                    Object.assign(registry, { ${entries.join(",")} });
                  `;
                  return contents;
                }

                build.onLoad({ filter: views_filter }, async () => {
                  const views = await views_base.files({
                    recursive: true,
                    filter: c => extensions.some(ext => c.path.endsWith(ext)),
                  });
                  let contents = `
                    const key = ${JSON.stringify(registry_key)};
                    export const registry = globalThis[key] ??= {};
                  `;
                  for (const view of views) {
                    const path = view.relativeTo(views_base);
                    contents += `export { default as ${await normalize(path)} }
                      from "view:${path}";\n`;
                  }
                  const pages = await route_pages();
                  for (const page of pages) {
                    const path = page.relativeTo(pages_base);
                    const name = await normalize(`$page/${path}`);
                    contents += `export { default as ${name} }
                      from "page:${path}";\n`;
                  }
                  return {
                    contents,
                    resolveDir: app.root.path,
                    watchDirs: [views_base.path, pages_base.path],
                    watchFiles: views.map(view => view.path),
                  };
                });
                build.onLoad(
                  { filter: /.*/, namespace: `${module_name}-group` },
                  async args => ({
                    contents: await group_registry(
                      await route_pages(args.path),
                    ),
                    resolveDir: app.root.path,
                    watchDirs: [pages_base.path],
                  }),
                );

                const filter = new RegExp(`(${extensions.map(e =>
                  e.replace(".", "\\.")).join("|")})$`);

                build.onLoad({ filter }, async args => {
                  if (args.namespace !== "file") return null;

                  const file = fs.ref(args.path);
                  // compile file to JavaScript and potentially CSS
                  const compiled = await compile_client(await file.text(), file
                    , false, build_ssr, partition.name);
                  let contents = compiled.js;

                  if (is.defined(init.css)
                    && !is.null(compiled.css)
                    && is.defined(compiled.css)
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

frontend_module.ssr = frontend_ssr;

export default frontend_module;
