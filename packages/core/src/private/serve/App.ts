import App from "#App";
import { s_config } from "#app/Facade";
import type Asset from "#asset/Asset";
import client_app_asset from "#client-app-asset";
import type { ClientAsset } from "#client/Data";
import type Font from "#asset/Font";
import type Script from "#asset/Script";
import type Style from "#asset/Style";
import Bag from "#Bag";
import type ServerView from "#client/ServerView";
import type ViewOptions from "#client/ViewOptions";
import type ViewResponse from "#client/ViewResponse";
import type CSP from "#CSP";
import E from "#errors";
import hash from "#hash";
import merge_headers from "#headers";
import i18n_module from "#i18n/module";
import location from "#location";
import type Mode from "#Mode";
import create from "#module/create";
import type RequestHook from "#module/RequestHook";
import handle from "#request/handle";
import parse from "#request/parse";
import RequestBag from "#request/RequestBag";
import { BodyPatch } from "#request/RequestBody";
import type RequestFacade from "#request/RequestFacade";
import FileRouter from "#route/FileRouter";
import group from "#route/group";
import RouteFailure from "#request/RouteFailure";
import route from "#request/route";
import request_storage from "#request/storage";
import type RouteHandler from "#route/Handler";
import type RoutePath from "#route/Path";
import router from "#route/router";
import dev_module from "#serve/dev-module";
import type ServeInit from "#serve/Init";
import session_module from "#session/module";
import tags from "#tags";
import assert from "@rcompat/assert";
import dict from "@rcompat/dict";
import type { FileRef } from "@rcompat/fs";
import fs from "@rcompat/fs";
import type { Actions, Conf, Method, Server, Timeout } from "@rcompat/http";
import http from "@rcompat/http";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import string from "@rcompat/string";
import type { Dict, PartialDict } from "@rcompat/type";
import p from "pema";
import ParseError from "pema/ParseError";

interface FullViewOptions extends ViewOptions {
  body: string;
  group?: string;
  partition?: string;
}

function is_request_hook(value: unknown): value is RequestHook {
  return is.function(value);
}

type Entry<T> = [keyof T, Required<T>[keyof T]];

const deroot = (pathname: string) => pathname.endsWith("/") && pathname !== "/"
  ? pathname.slice(0, -1)
  : pathname;
// remove excess slashes
const deslash = (url: string) => url.replaceAll(/\/{2,}/gu, _ => "/");
const title_element = /<title(?:\s[^>]*)?>[\s\S]*?<\/title>/giu;
const has_title_element = /<title(?:\s[^>]*)?>[\s\S]*?<\/title>/iu;
const title_content = /^<title(?:\s[^>]*)?>([\s\S]*)<\/title>$/iu;

const normalize = (pathname: string) => deroot(deslash(pathname));

export function special_handler(methods: RoutePath, method: Method) {
  return (methods[method] ?? methods.get)?.handler;
}

function query_input(url: URL, declared: string[]) {
  const names = new Map(declared.map(key => [key.toLowerCase(), key]));
  const seen = new Map<string, string>();
  const input: Dict<string> = {};

  for (const [raw, value] of url.searchParams) {
    const key = names.get(raw.toLowerCase()) ?? raw.toLowerCase();
    const previous = seen.get(key);
    if (is.defined(previous) && previous !== raw) {
      throw new ParseError([{
        input: raw,
        message: `query keys ${previous} and ${raw} differ only by case`,
        path: "",
        type: "duplicate",
      }]);
    }
    seen.set(key, raw);
    input[key] = value;
  }
  return input;
}

const to_csp = (config_csp: Entry<CSP>[], assets: CSP, override: CSP) =>
  config_csp
    // only csp entries in the config will be enriched
    .map<Entry<CSP>>(([key, directives]) =>
      // enrich with application assets
      [key, is.array(assets[key])
        ? directives.concat(...assets[key])
        : directives],
    )
    .map<Entry<CSP>>(([key, directives]) =>
      // enrich with explicit csp
      [key, is.array(override[key])
        ? directives.concat(...override[key])
        : directives],
    )
    .map(([key, directives]) => `${key} ${directives.join(" ")}`)
    .join(";");

const render_head = (assets: Asset[], head?: string) => {
  const fonts = assets.filter(asset => asset.src?.endsWith(".woff2") === true);
  const rest = assets.filter(asset =>
    asset.src?.endsWith(".woff2") !== true
    && asset.type !== "js",
  );

  return fonts.map(font =>
    tags.font({ href: font.src, type: "font/woff2" } as Font),
  ).join("\n").concat("\n", rest
    .map(({ code, inline, integrity, src, type }) =>
      type === "style"
        ? tags.style({ code, href: src, inline } as Style)
        : tags.script({ code, inline, integrity, src, type } as Script),
    ).join("\n")).concat("\n", head ?? "");
};

export function render_modulepreloads(
  assets: Asset[],
  imports: Dict<string[]>,
  roots: string[],
) {
  const roots_set = new Set(roots);
  const emitted = new Set<string>();
  const queue = [...roots];
  const preload: Asset[] = [];

  for (let index = 0; index < queue.length; index++) {
    for (const src of imports[queue[index]!] ?? []) {
      if (roots_set.has(src) || emitted.has(src)) continue;
      emitted.add(src);
      queue.push(src);
      const asset = assets.find(candidate =>
        candidate.src === src && candidate.type === "js");
      if (is.defined(asset)) preload.push(asset);
    }
  }

  return preload.map(asset => tags.modulepreload({
    href: asset.src!,
    integrity: asset.integrity,
  })).join("\n");
}

function render_entrypoint(asset: Asset) {
  if (asset.type === "style") {
    return tags.style({
      code: asset.code as string,
      href: asset.src,
      inline: asset.inline,
    } as Style);
  }

  return tags.script({
    code: asset.code as string,
    inline: asset.inline,
    integrity: asset.integrity,
    src: asset.src,
    type: "module",
  } as Script);
}

export function render_entrypoints(assets: Asset[], names: string[]) {
  return Object.fromEntries(names.map(name => {
    const emitted = assets.filter(asset => asset.entrypoint === name);

    if (emitted.length === 0) {
      throw new Error(`entrypoint ${name} not emitted`);
    }

    return [name, emitted.map(render_entrypoint).join("\n")];
  }));
}

export function select_client_assets(
  assets: Asset[],
  partition: string,
  group_name: string | undefined,
  entrypoints: ReadonlySet<string>,
): ClientAsset[] {
  return assets
    .filter(asset => asset.partition === partition
      && is.defined(asset.src)
      && ((asset.type === "style" && (is.undefined(asset.entrypoint)
        || asset.entrypoint === "app"
        || (is.defined(group_name) && asset.entrypoint === group_name)
        || entrypoints.has(asset.entrypoint)))
        || client_app_asset(asset, partition)
        || (is.defined(group_name) && asset.entrypoint === group_name)
        || (is.defined(asset.entrypoint) && entrypoints.has(asset.entrypoint))))
    .map(({ entrypoint, src, type }) => ({
      ...is.defined(entrypoint) ? { entrypoint } : {},
      src: src!,
      type: type as "js" | "style",
    }));
}

const placeholder = /%([A-Za-z_][\w-]*)%/gu;

export function render_placeholders(template: string, placeholders: Dict) {
  return template.replaceAll(placeholder, (_match, key: string) =>
    dict.has(placeholders, key) ? placeholders[key]?.toString() ?? "" : "");
}

const s_http = Symbol("s_http");

const asset_extensions = [".js", ".css", ".woff2"];

export function server_timeout(
  mode: Mode,
  timeout: Timeout | undefined,
  runtime_name = runtime.name,
) {
  if (mode === "production" || runtime_name === "deno") return timeout;
  return { ...timeout, inactivity: 0 };
}

export default class ServeApp extends App {
  #init: ServeInit;
  #server?: Server;
  #prepared = false;
  #views: Bag;
  #pages: Dict<string> = {};
  #csp: CSP = {};
  #assets: Asset[] = [];
  #serve_assets: {
    client: PartialDict<{ mime: string; data: string }>;
    entrypoints: PartialDict<string>;
    imports: Dict<string[]>;
    static: PartialDict<{ mime: string; data: string }>;
  };

  #templates: Dict<string>;
  #frontends: Map<string, ViewResponse> = new Map();
  #router: FileRouter;
  #route_metadata: Record<
    string,
    Record<string, { contentType?: string }>
  >;
  #entrypoints: Dict<Dict<string>> = {};

  constructor(rootfile: string, init: ServeInit) {
    const dir = fs.ref(rootfile).directory;
    super(dir, init.facade[s_config], {
      mode: init.mode,
      target: init.target,
      outdir: dir.path,
      log: init.log,
    });

    this.#init = init;
    this.#views = new Bag(
      (init.views ?? []).map(([k, v]) => {
        if (is.undefined(v.default)) throw E.view_missing_default_export(k);
        return [k, v.default] as [string, ServerView];
      }),
      name => {
        const f = fs.ref(name).path;
        const extension = Object.keys(this.frontends).find(e => f.endsWith(e));
        return is.undefined(extension) ? name : f.slice(0, -extension.length);
      },
    );
    this.#pages = Object.fromEntries(init.pages ?? []);
    this.#serve_assets = init.assets;
    this.#templates = init.templates;

    for (const [path, registered] of init.routes) {
      if (is_request_hook(registered)) {
        router.setHook(path, registered);
      } else {
        for (const [method, value] of Object.entries(registered)) {
          router.add(path, method as Method, value.handler, value.options);
        }
      }
    }

    const http_config = this.#init.facade[s_config].http;

    this.set(s_http, {
      host: http_config.host,
      port: http_config.port,
      ssl: this.secure ? {
        cert: this.root.join(http_config.ssl.cert!),
        key: this.root.join(http_config.ssl.key!),
      } : {},
    });

    this.#router = FileRouter.init({
      extensions: [".js"],
      specials: {
        error: { recursive: false },
        layout: { recursive: true },
        hook: { recursive: true },
      },
    }, init.routes.map(s => s[0]));
    this.#route_metadata = Object.fromEntries(
      init.routes.map(([path, routes]) => [
        `/${group.route_path(path)}`,
        Object.fromEntries(Object.entries(routes).map(([method, value]) => {
          return [method, { contentType: value.options.contentType }];
        })),
      ]),
    );

    if (init.mode === "development") this.module(dev_module());

    const assets = this.serve_assets.bind(this);
    const bound_route = (request: RequestFacade) => route(this, request);

    if (is.defined(init.session)) {
      this.module(session_module(init.session));
    }

    const i18n_config = init.facade[s_config].i18n;
    if (is.defined(i18n_config)) this.module(i18n_module(i18n_config));

    this.module(create({
      name: "builtin/handle",
      setup({ onHandle }) {
        onHandle(async request => {
          const asset = await assets(request.url.pathname);
          if (is.defined(asset)) return asset;

          return new Promise<Response>((resolve, reject) => {
            request_storage().run(request, async () => {
              try {
                resolve(await bound_route(request));
              } catch (e) {
                reject(e);
              }
            });
          });
        });
      },
    }));
  }

  get assets() {
    return this.#assets;
  }

  get route_metadata() {
    return this.#route_metadata;
  }

  get router() {
    return this.#router;
  }

  get frontends() {
    return Object.fromEntries(this.#frontends);
  }

  get views() {
    return this.#views;
  }

  headers(csp = {}) {
    const base = Object.entries(this.config("http.csp") ?? {}) as Entry<CSP>[];

    return {
      ...this.config("http.headers") ?? {},
      ...base.length === 0 ? {} : {
        "Content-Security-Policy": to_csp(
          base,
          this.#csp,
          csp),
      },
    };
  };

  render(content: Omit<FullViewOptions, keyof ResponseInit>) {
    const {
      body,
      group: route_group_name,
      partition = this.client_partitions.resolve("/").name,
      head,
      template,
      partial,
      placeholders = {},
    } = content;
    ["body", "head"].forEach(key => assert.undefined(placeholders[key]));
    if (partial === true) return body;

    const entrypoint_names = Object.keys(this.config("entrypoints") ?? {});
    const group_name = is.undefined(route_group_name)
      ? undefined
      : group.group_entrypoint(route_group_name);
    const partition_assets = this.#assets.filter(asset =>
      asset.partition === partition);
    const preload_roots = partition_assets.flatMap(asset =>
      asset.type === "js"
        && (asset.entrypoint === "app"
          || (is.defined(group_name) && asset.entrypoint === group_name))
        && is.defined(asset.src)
        && head?.includes(`src="${asset.src}"`) === true
        ? [asset.src]
        : []);
    const modulepreloads = render_modulepreloads(
      partition_assets,
      this.#serve_assets.imports,
      preload_roots,
    );
    const rendered_head = render_head(
      partition_assets.filter(asset =>
        (is.undefined(asset.entrypoint)
          || asset.entrypoint === "app"
          || asset.entrypoint === group_name)
        && !entrypoint_names.includes(asset.entrypoint ?? ""),
      ),
      [modulepreloads, head ?? ""].filter(value => value !== "").join("\n"),
    );

    const template_body = has_title_element.test(head ?? "")
      ? this.template(template).replaceAll(title_element, title => {
        const fallback = title.match(title_content)?.[1] ?? "";
        return `<template data-primate-title-fallback>${fallback}</template>`;
      })
      : this.template(template);

    return render_placeholders(template_body, {
      ...this.#entrypoints[partition],
      ...placeholders,
      body,
      head: rendered_head,
    });
  }

  body_length(body: BodyInit | null): number {
    return is.string(body) ? string.utf8.size(body) : 0;
  }

  respond(body: BodyInit | null, init?: ResponseInit) {
    const status = p.uint.values(http.Status).default(http.Status.OK)
      .parse(init?.status);
    const body_length = this.body_length(body);
    return new Response(body, {
      headers: merge_headers(
        { "Content-Type": http.MIME.TEXT_HTML },
        this.headers(),
        init?.headers,
        body_length > 0
          ? { "Content-Length": String(body_length) }
          : undefined,
      ),
      status,
    });
  };

  client_assets(
    partition: string,
    route_group_name?: string,
    template_name?: string,
    overridden: string[] = [],
  ): ClientAsset[] {
    const template = this.template(template_name);
    const entrypoints = new Set(Object.keys(this.config("entrypoints") ?? {})
      .filter(name => !overridden.includes(name)
        && template.includes(`%${name}%`)));
    const group_name = is.undefined(route_group_name)
      ? undefined
      : group.group_entrypoint(route_group_name);
    return select_client_assets(
      this.#assets,
      partition,
      group_name,
      entrypoints,
    );
  }

  view(options: FullViewOptions) {
    // split render and respond options
    const {
      headers = {},
      status = http.Status.OK,
      statusText,
      ...rest
    } = options;
    return this.respond(this.render(rest), { headers, status });
  };

  media(content_type: string, response: ResponseInit = {}): ResponseInit {
    return {
      headers: { ...response.headers, "Content-Type": content_type },
      status: response.status ?? http.Status.OK,
    };
  };

  create_csp() {
    this.#csp = this.#assets.map(({ integrity, type: directive }) =>
      [`${directive === "style" ? "style" : "script"}-src`, integrity])
      .reduce((csp: CSP, [directive, _hash]) =>
      ({
        ...csp,
        [directive]: csp[directive as keyof CSP]!.concat(`'${_hash}'`),
      }),
        { "script-src": [], "style-src": [] },
      );
  };

  frontend(extension: string, view_response: ViewResponse) {
    if (this.#frontends.has(extension)) {
      throw E.view_duplicate_extension(extension);
    }
    this.#frontends.set(extension, view_response);
  };

  template(name?: string) {
    const template_name = name ?? location.app_html;
    return this.#templates[template_name];
  }

  page(pathname: string) {
    const key = this.#pages[pathname];
    if (is.undefined(key)) throw E.response_page_missing(pathname);
    return key;
  }

  async #try_serve(ref: FileRef) {
    if (await ref.exists() && await ref.type() === "file") {
      return new Response(ref.stream(), {
        headers: {
          "Content-Type": http.toMIME(ref.name),
          "Content-Length": String(await ref.size()),
        },
        status: http.Status.OK,
      });
    }
  }

  async serve_assets(pathname: string) {
    const static_root = this.config("http.static.root");

    if (!pathname.startsWith(static_root)) return undefined;

    if (this.mode === "development") {
      const relative_pathname = pathname.replace(/^\/+/u, "");
      const client_asset = this.root.join(location.client, relative_pathname);
      const client_response = await this.#try_serve(client_asset);
      if (is.defined(client_response)) return client_response;

      const static_asset = this.root.join(
        "..",
        location.static,
        relative_pathname,
      );
      const static_response = await this.#try_serve(static_asset);
      if (is.defined(static_response)) return static_response;

      return undefined;
    }

    const assets = this.#serve_assets;
    const asset = assets.client[pathname] ?? assets.static[pathname];
    if (is.undefined(asset)) return undefined;

    const binary = atob(asset.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    return new Response(bytes, {
      headers: {
        "Content-Type": asset.mime,
        "Content-Length": String(bytes.length),
      },
      status: http.Status.OK,
    });
  }

  async prepare() {
    if (this.#prepared) return;
    if (this.mode === "production") {
      this.#assets = await Promise.all(
        Object.entries(this.#serve_assets.client)
          .filter(([src]) => asset_extensions.some(ext => src.endsWith(ext)))
          .map(async ([src, asset]) => {
            const type = src.endsWith(".css") ? "style" : "js";
            const code = atob(asset!.data);

            return {
              code,
              entrypoint: this.#serve_assets.entrypoints[src],
              partition: this.client_partitions.resolve_asset(src).name,
              inline: false,
              integrity: await hash(code),
              src,
              type,
            };
          }));
    } else {
      const client_dir = this.root.join(location.client);
      const files = await client_dir.exists()
        ? await client_dir.files({
          recursive: true,
          filter: info => asset_extensions.includes(info.extension),
        })
        : [];

      this.#assets = await Promise.all(
        files.map(async (file) => {
          const type = file.extension === ".css" ? "style" : "js";
          const code = await file.text();
          const relative = file.relativeTo(client_dir).replaceAll("\\", "/");
          const src = relative.startsWith("/") ? relative : `/${relative}`;

          return {
            code,
            entrypoint: this.#serve_assets.entrypoints[src],
            partition: this.client_partitions.resolve_asset(src).name,
            inline: false,
            integrity: await hash(code),
            src,
            type,
          };
        }));
    }

    const entrypoints = Object.keys(this.config("entrypoints") ?? {});
    this.#entrypoints = Object.fromEntries(
      this.client_partitions.values.map(partition => [
        partition.name,
        render_entrypoints(
          this.#assets.filter(asset => asset.partition === partition.name),
          entrypoints,
        ),
      ]),
    );

    this.create_csp();
    this.#prepared = true;
  }

  async request(request: Request) {
    try {
      return await handle(this, parse(request));
    } catch (error) {
      this.log.error(error);
      return new Response(null, {
        headers: {
          "Content-Length": String(0),
          "Cache-Control": "no-cache",
        },
        status: http.Status.INTERNAL_SERVER_ERROR,
      });
    }
  }

  async start() {
    await this.prepare();

    this.#server = await http.serve(
      request => this.request(request as Request),
      {
        ...this.get<Conf>(s_http),
        timeout: server_timeout(this.mode, this.config("http.timeout")),
      },
    );

    function bright(x: unknown) {
      return `\x1b[38;2;0;200;255m${x}\x1b[0m`;
    }
    this.log.print`» app url     ${bright(this.url)}\n`;
  };

  stop() {
    if (is.undefined(this.#server)) return;
    this.#server.stop();
    this.#server = undefined;
    this.log.system`stopped ${this.url}`;
  };

  upgrade(request: Request, actions: Actions) {
    if (is.undefined(this.#server)) {
      throw new Error("WebSocket upgrades require a served application");
    }
    return this.#server.upgrade(request, actions);
  }

  async route(request: RequestFacade) {
    const pathname = normalize(request.url.pathname);
    const matched = this.router.match(request.original);
    if (is.undefined(matched)) {
      this.log.trace`no ${request.method} route to ${pathname}`;
      return undefined;
    }

    try {
      const method = request.method.toLowerCase() as Method;
      const specials = matched.specials;
      const errors = (specials.error ?? [])
        .map(path => ({
          handler: special_handler(router.get(path), method),
          path,
        }))
        .filter(({ handler }) => is.defined(handler))
        .toReversed() as { handler: RouteHandler; path: string }[];
      const layouts = (specials.layout ?? [])
        .map(path => ({
          handler: special_handler(router.get(path), method),
          path,
        }))
        .filter(({ handler }) => is.defined(handler))
        .toReversed() as { handler: RouteHandler; path: string }[];
      const hooks = (specials.hook ?? [])
        .toReversed()
        .flatMap(v => router.getHooks(v));
      const methods = router.get(matched.path)!;
      const is_head = method === "head";
      const actual_method = is_head && is.undefined(methods.head)
        ? "get"
        : method;

      const route_path = methods[actual_method];

      if (is.undefined(route_path)) {
        this.log.trace`${matched.path} has no method ${method}`;
        return undefined;
      }
      const handler = route_path.handler;

      const { contentType, body, path, query } = route_path.options;

      if (is.defined(contentType)) {
        const raw = request.headers.try("content-type") ?? "";
        const actual = raw.split(";")[0].trim().toLowerCase();
        if (actual !== contentType) {
          throw E.request_content_type_mismatch(contentType, actual);
        }
      }

      const params = is.defined(path)
        ? await path.parse(matched.params) as PartialDict<string>
        : matched.params as PartialDict<string>;
      const query_params = is.defined(query)
        ? await query.parse(query_input(
          request.url,
          Object.keys(query.properties),
        )) as PartialDict<string>
        : undefined;

      const refined = Object.assign(Object.create(request), {
        path: new RequestBag(params,
          "path",
          {
            normalize: k => k.toLowerCase(),
            raw: request.url.pathname,
          },
        ),
        ...(is.defined(query_params)
          ? {
            query: new RequestBag(query_params, "query", {
              normalize: k => k.toLowerCase(),
              raw: request.url.search,
            }),
          }
          : {}),
        ...(is.defined(body) && is.defined(contentType)
          ? { body: request.body[BodyPatch]({ contentType, schema: body }) }
          : {}),
      });

      return {
        errors, hooks, layouts, handler, request: refined, is_head,
        path: matched.path,
      };
    } catch (cause) {
      throw new RouteFailure(cause, matched.path);
    }
  }

  error_route(request: RequestFacade) {
    const matched = this.router.match(request.original);
    if (is.undefined(matched)) return undefined;
    const method = request.method.toLowerCase() as Method;
    return (matched.specials.error ?? [])
      .toReversed()
      .map(path => ({
        handler: special_handler(router.get(path), method),
        path,
      }))
      .find(({ handler }) => is.defined(handler)) as
        { handler: RouteHandler; path: string } | undefined;
  }
}
