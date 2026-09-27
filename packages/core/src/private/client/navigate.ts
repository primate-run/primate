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

async function goto(target: Location, state = false, after?: () => void) {
  try {
    const { scrollTop } = globalThis.document.scrollingElement!;
    const { location } = globalThis;
    const path = target.pathname + target.search;
    const { requested, response } = await transport.refetch(path, { headers });

    if (transport.is_json(response)) {
      if (response.ok) {
        const data = await response.json();
        if (!root.same(data)) {
          location.assign(requested.toString() + target.hash);
          return;
        }
        root.update(data);
      }
      if (state) {
        storage.new({ hash: location.hash, pathname: location.pathname, scrollTop });
        history.pushState({}, "", `${path}${target.hash}`);
      }
      after?.();
      return;
    }
    const dest = response.type !== "opaqueredirect"
      ? requested.toString() + target.hash
      : new URL(target.pathname + target.hash, location.href).toString();
    location.assign(dest);
  } catch (error) {
    console.warn(error);
  }
}

async function go(href: string, event?: Event) {
  const { location } = globalThis;
  const url = new URL(href, location.href);
  const { hash, pathname, search } = url;

  if (url.origin !== location.origin) {
    if (event === undefined) location.assign(url.toString());
    return;
  }

  event?.preventDefault();

  if (location.pathname !== pathname || location.search !== search) {
    await goto(url, true, () => {
      scroll_hash(hash);
      globalThis.dispatchEvent(new Event("updated"));
    });
  }

  if (location.hash !== hash) {
    const { scrollTop } = globalThis.document.scrollingElement!;
    storage.new({ hash: location.hash, pathname: location.pathname, scrollTop, stop: true });
    history.pushState(null, "", `${location.pathname}${location.search}${hash}`);
    scroll_hash(hash);
  }
}

const navigate = {
  go,
  goto,
  scroll_hash,
};

export default navigate;
