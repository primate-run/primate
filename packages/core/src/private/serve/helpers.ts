import type Asset from "#asset/Asset";
import client_app_asset from "#client-app-asset";
import type { ClientAsset } from "#client/Data";
import type Font from "#asset/Font";
import type Script from "#asset/Script";
import type Style from "#asset/Style";
import type Mode from "#Mode";
import type RoutePath from "#route/Path";
import tags from "#tags";
import dict from "@rcompat/dict";
import type { Method, Timeout } from "@rcompat/http";
import runtime from "@rcompat/runtime";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

function special_handler(methods: RoutePath, method: Method) {
  return (methods[method] ?? methods.get)?.handler;
}

function render_modulepreloads(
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

function render_head(assets: Asset[], head?: string) {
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
}

function render_entrypoints(assets: Asset[], names: string[]) {
  return Object.fromEntries(names.map(name => {
    const emitted = assets.filter(asset => asset.entrypoint === name);

    if (emitted.length === 0) {
      throw new Error(`entrypoint ${name} not emitted`);
    }

    return [name, emitted.map(render_entrypoint).join("\n")];
  }));
}

function select_client_assets(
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

function render_placeholders(template: string, placeholders: Dict) {
  return template.replaceAll(placeholder, (_match, key: string) =>
    dict.has(placeholders, key) ? placeholders[key]?.toString() ?? "" : "");
}

function server_timeout(
  mode: Mode,
  timeout: Timeout | undefined,
  runtime_name = runtime.name,
) {
  if (mode === "production" || runtime_name === "deno") return timeout;
  return { ...timeout, inactivity: 0 };
}

const serve_helpers = {
  render_entrypoints,
  render_head,
  render_modulepreloads,
  render_placeholders,
  select_client_assets,
  server_timeout,
  special_handler,
};

export default serve_helpers;
