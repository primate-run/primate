import root from "#client/root";
import storage from "#client/storage";
import transport from "#client/transport";
import http from "@rcompat/http";
import is from "@rcompat/is";

const headers = {
  Accept: http.MIME.APPLICATION_JSON,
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

const scroll_hash = (hash: string) => {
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
  }
};

type Location = {
  hash: string;
  pathname: string;
  search: string;
};

export type NavigateOptions = {
  replace?: boolean;
  shallow?: boolean;
};

let current = 0;
const supersede = () => ++current;

async function goto(
  target: Location,
  state = false,
  after?: () => void,
  operation = supersede(),
) {
  try {
    const { scrollTop } = globalThis.document.scrollingElement!;
    const { location } = globalThis;
    const path = target.pathname + target.search;
    const { requested, response } = await transport.refetch(path, { headers });
    if (operation !== current) return false;

    if (transport.is_json(response)) {
      if (response.ok) {
        const data = await response.json();
        if (operation !== current) return false;
        if (!root.same(data)) {
          location.assign(requested.toString() + target.hash);
          return false;
        }
        root.update(data);
      }
      if (state) {
        storage.new({ hash: location.hash, pathname: location.pathname, scrollTop });
        storage.push({}, `${path}${target.hash}`);
      }
      after?.();
      return true;
    }
    const dest = response.type !== "opaqueredirect"
      ? requested.toString() + target.hash
      : new URL(target.pathname + target.hash, location.href).toString();
    location.assign(dest);
    return false;
  } catch (error) {
    console.warn(error);
    return false;
  }
}

async function go(
  href: string,
  options_or_event: NavigateOptions | Event = {},
  passed_event?: Event,
) {
  const has_event = is.function(
    (options_or_event as Partial<Event>).preventDefault,
  );
  const options = has_event ? {} : options_or_event as NavigateOptions;
  const event = has_event ? options_or_event as Event : passed_event;
  const operation = supersede();
  const { location } = globalThis;
  const url = new URL(href, location.href);
  const { hash, pathname, search } = url;

  if (url.origin !== location.origin) {
    if (event === undefined) location.assign(url.toString());
    return;
  }

  event?.preventDefault();

  if (options.shallow === true && location.pathname === pathname) {
    const target = `${pathname}${search}${hash}`;
    if (options.replace === true) {
      storage.replace({}, target, false);
    } else {
      const { scrollTop } = globalThis.document.scrollingElement!;
      storage.new({
        hash: location.hash,
        pathname: location.pathname,
        scrollTop,
      });
      storage.push({}, target, false);
    }
    root.shallow(url);
    return;
  }

  if (location.pathname !== pathname || location.search !== search) {
    const completed = await goto(url, true, () => {
      scroll_hash(hash);
      globalThis.dispatchEvent(new Event("updated"));
    }, operation);
    if (!completed) return;
  }

  if (location.hash !== hash) {
    const { scrollTop } = globalThis.document.scrollingElement!;
    storage.new({ hash: location.hash, pathname: location.pathname, scrollTop, stop: true });
    storage.push(null, `${location.pathname}${location.search}${hash}`, false);
    scroll_hash(hash);
  }
}

const shallow = (location: Location) => {
  supersede();
  root.shallow(new URL(
    `${location.pathname}${location.search}${location.hash}`,
    globalThis.location.href,
  ));
};

const navigate = {
  go,
  goto,
  shallow,
  scroll_hash,
};

export default navigate;
