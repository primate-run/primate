import assets from "#client/assets";
import type Data from "#client/Data";
import navigation_event from "#client/navigation-event";
import root from "#client/root";
import storage from "#client/storage";
import transport from "#client/transport";
import http from "@rcompat/http";
import is from "@rcompat/is";

const headers = {
  Accept: http.MIME.APPLICATION_JSON,
  "Primate-Navigation": "true",
};

const get_by_id_or_name = (name: string): HTMLElement | undefined =>
  document.getElementById(name) ?? document.getElementsByName(name)[0];

const decode_fragment = (fragment: string) => {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
};

const scroll_hash = (hash: string, retry = true) => {
  if (hash === "") {
    globalThis.scrollTo(0, 0);
    return;
  }

  const fragment = hash.slice(1);
  const target = get_by_id_or_name(fragment)
    ?? get_by_id_or_name(decode_fragment(fragment));
  if (is.defined(target)) {
    target.scrollIntoView();
  } else if (fragment.toLowerCase() === "top") {
    globalThis.scrollTo(0, 0);
  } else if (retry) {
    const observer = new MutationObserver(() => {
      if (globalThis.location.hash !== hash) {
        observer.disconnect();
        globalThis.clearTimeout(timeout);
        return;
      }
      if (!is.defined(get_by_id_or_name(fragment))
        && !is.defined(get_by_id_or_name(decode_fragment(fragment)))) return;
      observer.disconnect();
      globalThis.clearTimeout(timeout);
      scroll_hash(hash, false);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timeout = globalThis.setTimeout(() => observer.disconnect(), 1000);
  }
};

type Location = {
  hash: string;
  pathname: string;
  search: string;
};

export type NavigationOptions = {
  replace?: boolean;
  shallow?: boolean;
  state?: unknown;
};

type NavigationResult = "completed" | "failed" | "superseded" | "unloading";

let current = 0;
let controller: AbortController | undefined;
let foreground: number | undefined;
let running_refresh: number | undefined;
let pending_state: { operation: number; value: unknown } | undefined;
let pending_refresh: {
  promise: Promise<boolean>;
  resolve: (result: boolean) => void;
} | undefined;
const supersede = () => {
  controller?.abort();
  controller = new AbortController();
  return ++current;
};
const queue_refresh = () => {
  if (is.undefined(pending_refresh)) {
    let resolve!: (result: boolean) => void;
    const promise = new Promise<boolean>(done => resolve = done);
    pending_refresh = { promise, resolve };
  }
  return pending_refresh.promise;
};
const flush_refresh = () => {
  if (is.undefined(pending_refresh) || is.defined(foreground)
    || is.defined(running_refresh)) return;
  const pending = pending_refresh;
  pending_refresh = undefined;
  void run_refresh().then(pending.resolve);
};
const begin = () => {
  if (is.defined(running_refresh)) {
    // A foreground operation aborts the refresh, but must not lose the update.
    queue_refresh();
    running_refresh = undefined;
  }
  const operation = supersede();
  foreground = operation;
  return operation;
};
const finish = (operation: number) => {
  if (foreground !== operation) return;
  foreground = undefined;
  flush_refresh();
};
const active = (operation: number) => operation === current;
const signal = (operation: number) => {
  if (active(operation) && is.defined(controller)) return controller.signal;
  const aborted = new AbortController();
  aborted.abort();
  return aborted.signal;
};
const stage_state = (operation: number, value: unknown) => {
  pending_state = { operation, value };
};
const clear_state = (operation: number) => {
  if (pending_state?.operation === operation) pending_state = undefined;
};
const state = () => pending_state?.operation === current
  ? globalThis.structuredClone(pending_state.value)
  : storage.state();

async function update(data: Data, valid: () => boolean = () => true) {
  if (!valid()) return false;
  if (root.same(data)) {
    root.update(data);
    return valid();
  }

  const prepared = await assets.prepare(data);
  if (!valid()) {
    assets.discard(prepared);
    return false;
  }
  if (root.compatible(data)) {
    assets.activate(prepared);
    root.group(data.group);
    root.update(data);
    return valid();
  }
  await root.dispose();
  if (!valid()) {
    assets.discard(prepared);
    return false;
  }
  assets.activate(prepared);
  storage.partition(data.partition);
  await root.mount(data);
  return valid();
}

async function goto(
  target: Location,
  write_history = false,
  after?: (destination: URL) => void,
  operation?: number,
  preserve_location = false,
  entry_state?: unknown,
  replace = false,
): Promise<NavigationResult> {
  const owned = is.undefined(operation);
  operation ??= begin();
  try {
    const { scrollTop } = globalThis.document.scrollingElement!;
    const { location } = globalThis;
    const path = target.pathname + target.search;
    const { requested, response } = await transport.refetch(
      path + target.hash,
      { headers, signal: signal(operation) },
    );
    if (operation !== current) return "superseded";
    if (preserve_location
      && requested.pathname + requested.search !== path) return "failed";

    if (transport.is_json(response) || transport.is_page(response)) {
      if (!response.ok) return "failed";
      const data = await transport.page(response);
      if (operation !== current) return "superseded";
      const destination_state = data.partition === root.partition()
        ? entry_state
        : undefined;
      if (write_history) stage_state(operation, destination_state);
      if (!await update(data, () => operation === current)
        || operation !== current) return "superseded";
      if (write_history) {
        const destination = requested.pathname + requested.search
          + requested.hash;
        if (replace) {
          storage.replace(destination_state, destination);
        } else {
          storage.new({
            hash: location.hash, pathname: location.pathname, scrollTop,
          });
          storage.push(destination_state, destination);
        }
        clear_state(operation);
      }
      after?.(requested);
      return "completed";
    }
    // Let the browser render redirects and non-JSON error pages.
    if (preserve_location) return "failed";
    const dest = response.type !== "opaqueredirect"
      ? requested.toString()
      : new URL(
        target.pathname + target.search + target.hash,
        location.href,
      ).toString();
    location.assign(dest);
    return "unloading";
  } catch (error) {
    if (operation !== current) return "superseded";
    console.warn(error);
    return "failed";
  } finally {
    clear_state(operation);
    if (owned) finish(operation);
  }
}

async function run_refresh() {
  const operation = supersede();
  running_refresh = operation;
  const { hash, pathname, search } = globalThis.location;
  try {
    const result = await goto({ hash, pathname, search }, false, () => {
      navigation_event.end("refresh");
    }, operation, true);
    return result === "completed";
  } finally {
    if (running_refresh === operation) {
      running_refresh = undefined;
      flush_refresh();
    }
  }
}

function refresh() {
  if (is.defined(foreground) || is.defined(running_refresh)) {
    return queue_refresh();
  }
  return run_refresh();
}

async function go(
  href: string,
  options_or_event: NavigationOptions | Event = {},
  passed_event?: Event,
) {
  const has_event = is.function(
    (options_or_event as Partial<Event>).preventDefault,
  );
  const options = has_event ? {} : options_or_event as NavigationOptions;
  const event = has_event ? options_or_event as Event : passed_event;
  const { location } = globalThis;
  const url = new URL(href, location.href);
  const { hash, pathname, search } = url;
  let destination_hash = hash;

  if (url.origin !== location.origin) {
    supersede();
    if (is.undefined(event)) location.assign(url.toString());
    return;
  }

  event?.preventDefault();
  const entry_state = "state" in options
    ? globalThis.structuredClone(options.state)
    : undefined;

  if (options.shallow === true && location.pathname === pathname) {
    const operation = begin();
    try {
      const target = `${pathname}${search}${hash}`;
      if (options.replace === true) {
        storage.replace(entry_state, target, false);
      } else {
        const { scrollTop } = globalThis.document.scrollingElement!;
        storage.new({
          hash: location.hash,
          pathname: location.pathname,
          scrollTop,
        });
        storage.push(entry_state, target, false);
      }
      root.shallow(url);
    } finally {
      finish(operation);
    }
    return;
  }

  if (location.pathname !== pathname || location.search !== search) {
    const operation = begin();
    try {
      const completed = await goto(url, true, destination => {
        destination_hash = destination.hash;
        scroll_hash(destination.hash);
        navigation_event.end("navigate");
      }, operation, false, entry_state, options.replace === true);
      if (completed !== "completed") return;
    } finally {
      finish(operation);
    }
  } else if (location.hash !== destination_hash) {
    const operation = begin();
    try {
      const target = location.pathname + location.search + destination_hash;
      if (options.replace === true) {
        storage.replace(entry_state, target, false);
      } else {
        const { scrollTop } = globalThis.document.scrollingElement!;
        storage.new({
          hash: location.hash,
          pathname: location.pathname,
          scrollTop,
          stop: true,
        });
        storage.push(entry_state, target, false);
      }
      scroll_hash(destination_hash);
    } finally {
      finish(operation);
    }
  }
}

const shallow = (location: Location) => {
  const operation = begin();
  try {
    root.shallow(new URL(
      `${location.pathname}${location.search}${location.hash}`,
      globalThis.location.href,
    ));
  } finally {
    finish(operation);
  }
};

const navigate = {
  active,
  begin,
  clear_state,
  finish,
  go,
  goto,
  refresh,
  signal,
  shallow,
  stage_state,
  state,
  scroll_hash,
  update,
};

export default navigate;
