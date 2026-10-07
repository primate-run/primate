import type Data from "#client/Data";
import root from "#client/root";
import is from "@rcompat/is";

type Prepared = {
  added: HTMLLinkElement[];
  reusable_styles: HTMLLinkElement[];
  scripts: HTMLScriptElement[];
  styles: HTMLLinkElement[];
};

type AssetState = {
  reusable_styles: Map<string, HTMLLinkElement>;
  failures: Map<string, number>;
  loaded: Set<string>;
  styles: HTMLLinkElement[];
};

const key = "__primate_client_assets__";
const state: AssetState = (globalThis as any)[key] ??= {
  reusable_styles: new Map(),
  failures: new Map(),
  loaded: new Set(),
  styles: [],
};

const absolute = (src: string) => new URL(src, location.href).href;

async function import_module(src: string) {
  const url = absolute(src);
  if (state.loaded.has(url)) return;
  const failures = state.failures.get(url) ?? 0;
  const import_url = new URL(url);
  if (failures > 0) {
    import_url.searchParams.set("primate-retry", String(failures));
  }
  try {
    await import(import_url.href);
  } catch (error) {
    state.failures.set(url, failures + 1);
    throw error;
  }
  state.failures.delete(url);
  state.loaded.add(url);
}

async function load_script(src: string) {
  const url = absolute(src);
  if (state.loaded.has(url)) return;
  const failures = state.failures.get(url) ?? 0;
  const retry = new URL(url);
  if (failures > 0) retry.searchParams.set("primate-retry", String(failures));
  try {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.type = "module";
      script.src = retry.href;
      script.addEventListener("load", () => resolve(), { once: true });
      script.addEventListener("error", () => {
        reject(new Error(`Failed to load client script ${src}`));
      }, { once: true });
      document.head.append(script);
    });
  } catch (error) {
    state.failures.set(url, failures + 1);
    throw error;
  }
  state.failures.delete(url);
  state.loaded.add(url);
}

async function initial(data: Data) {
  data.assets
    .filter(asset => asset.type === "js")
    .forEach(asset => state.loaded.add(absolute(asset.src)));
  const sources = new Set(data.assets
    .filter(asset => asset.type === "style")
    .map(asset => absolute(asset.src)));
  state.styles = [...document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )].filter(link => sources.has(link.href));
  const reusable = new Set(data.assets.filter(asset =>
    asset.type === "style"
    && asset.entrypoint?.startsWith("group-") === true)
    .map(asset => absolute(asset.src)));
  state.styles.filter(style => reusable.has(style.href))
    .forEach(style => state.reusable_styles.set(style.href, style));
}

function stylesheet(src: string) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = src;
  link.media = "not all";
  const loaded = new Promise<void>((resolve, reject) => {
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => {
      reject(new Error(`Failed to load client stylesheet ${src}`));
    }, { once: true });
  });
  document.head.append(link);
  return { link, loaded };
}

async function prepare(data: Data): Promise<Prepared> {
  const pending_scripts: HTMLScriptElement[] = [];
  const added: HTMLLinkElement[] = [];
  const reusable_styles: HTMLLinkElement[] = [];
  const styles: HTMLLinkElement[] = [];
  try {
    const active = new Map(state.styles.map(style => [style.href, style]));
    const stylesheets = data.assets.filter(asset => asset.type === "style")
      .flatMap(asset => {
        const reusable = asset.entrypoint?.startsWith("group-") === true;
        const src = absolute(asset.src);
        const existing = active.get(src)
          ?? (reusable ? state.reusable_styles.get(src) : undefined);
        if (!is.undefined(existing)) {
          styles.push(existing);
          if (reusable) reusable_styles.push(existing);
          return [];
        }
        const created = stylesheet(asset.src);
        added.push(created.link);
        if (reusable) reusable_styles.push(created.link);
        styles.push(created.link);
        return [created];
      });
    await Promise.all(stylesheets.map(({ loaded }) => loaded));

    const scripts = data.assets.filter(asset => asset.type === "js");
    const app = scripts.find(asset => asset.entrypoint === "app");
    if (is.undefined(app)) {
      throw new Error(
        `Client app asset missing for partition ${data.partition}`,
      );
    }

    const app_url = absolute(app.src);
    if (!state.loaded.has(app_url)) {
      const ready = root.ready(data.partition);
      await import_module(app_url);
      await ready;
    }
    for (const group of scripts.filter(asset =>
      asset.entrypoint?.startsWith("group-") === true)) {
      await load_script(group.src);
    }
    for (const asset of scripts.filter(candidate => candidate !== app
      && candidate.entrypoint?.startsWith("group-") !== true)) {
      const url = absolute(asset.src);
      if (state.loaded.has(url)) continue;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to load client script ${asset.src}`);
      }
      const element = document.createElement("script");
      element.type = "module";
      element.textContent = await response.text();
      element.dataset.src = url;
      pending_scripts.push(element);
    }
    return {
      added,
      reusable_styles,
      scripts: pending_scripts,
      styles,
    };
  } catch (error) {
    added.forEach(style => style.remove());
    throw error;
  }
}

function activate(prepared: Prepared) {
  state.styles.filter(style => !prepared.styles.includes(style))
    .forEach(style => {
      if (state.reusable_styles.has(style.href)) style.media = "not all";
      else style.remove();
    });
  prepared.styles.forEach(style => {
    style.media = "";
    if (!style.isConnected) document.head.append(style);
  });
  prepared.reusable_styles.forEach(style => {
    state.reusable_styles.set(style.href, style);
  });
  prepared.scripts.forEach(script => {
    state.loaded.add(script.dataset.src!);
    document.head.append(script);
  });
  state.styles = prepared.styles;
}

function discard(prepared: Prepared) {
  prepared.added.forEach(style => style.remove());
}

const assets = { activate, discard, initial, prepare };

export default assets;
