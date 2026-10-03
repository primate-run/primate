import type Data from "#client/Data";
import root from "#client/root";
import is from "@rcompat/is";

type Prepared = {
  scripts: HTMLScriptElement[];
  styles: HTMLLinkElement[];
};

type AssetState = {
  failures: Map<string, number>;
  loaded: Set<string>;
  styles: HTMLLinkElement[];
};

const key = "__primate_client_assets__";
const state: AssetState = (globalThis as any)[key] ??= {
  failures: new Map(),
  loaded: new Set(),
  styles: [],
};

const absolute = (src: string) => new URL(src, location.href).href;

function initial(data: Data) {
  data.assets
    .filter(asset => asset.type === "js")
    .forEach(asset => state.loaded.add(absolute(asset.src)));
  const sources = new Set(data.assets
    .filter(asset => asset.type === "style")
    .map(asset => absolute(asset.src)));
  state.styles = [...document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )].filter(link => sources.has(link.href));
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
  const styles: HTMLLinkElement[] = [];
  try {
    const stylesheets = data.assets
      .filter(asset => asset.type === "style")
      .map(asset => stylesheet(asset.src));
    styles.push(...stylesheets.map(({ link }) => link));
    await Promise.all(stylesheets.map(({ loaded }) => loaded));

    const scripts = data.assets.filter(asset => asset.type === "js");
    const app = scripts.find(asset => asset.entrypoint === "app");
    if (is.undefined(app)) {
      throw new Error(`Client app asset missing for partition ${data.partition}`);
    }

    const app_url = absolute(app.src);
    if (!state.loaded.has(app_url)) {
      const ready = root.ready(data.partition);
      const failures = state.failures.get(app_url) ?? 0;
      const import_url = new URL(app_url);
      if (failures > 0) {
        import_url.searchParams.set("primate-retry", String(failures));
      }
      try {
        await import(import_url.href);
        await ready;
      } catch (error) {
        state.failures.set(app_url, failures + 1);
        throw error;
      }
      state.failures.delete(app_url);
      state.loaded.add(app_url);
    }
    for (const asset of scripts.filter(candidate => candidate !== app)) {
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
      scripts: pending_scripts,
      styles,
    };
  } catch (error) {
    styles.forEach(style => style.remove());
    throw error;
  }
}

function activate(prepared: Prepared) {
  state.styles.forEach(style => style.remove());
  prepared.styles.forEach(style => {
    style.media = "";
    if (!style.isConnected) document.head.append(style);
  });
  prepared.scripts.forEach(script => {
    state.loaded.add(script.dataset.src!);
    document.head.append(script);
  });
  state.styles = prepared.styles;
}

function discard(prepared: Prepared) {
  prepared.styles.forEach(style => style.remove());
}

const assets = { activate, discard, initial, prepare };

export default assets;
