import storage from "#client/storage";

export type NavigationSource = "form" | "history" | "navigate" | "refresh";

export type NavigationEventDetail = {
  source: NavigationSource;
  state: unknown;
  url: string;
};

export type NavigationListener = (detail: NavigationEventDetail) => void;

function after(listener: NavigationListener) {
  const handle = (event: Event) => {
    listener((event as CustomEvent<NavigationEventDetail>).detail);
  };
  globalThis.addEventListener("primate:navigation-end", handle);
  return () => globalThis.removeEventListener("primate:navigation-end", handle);
}

function end(source: NavigationSource) {
  const detail: NavigationEventDetail = {
    source,
    state: storage.state(),
    url: globalThis.location.href,
  };
  globalThis.dispatchEvent(new CustomEvent("primate:navigation-end", {
    detail,
  }));
}

const navigation_event = { after, end };

export default navigation_event;
