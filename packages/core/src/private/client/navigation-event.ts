export type NavigationSource = "form" | "history" | "navigate" | "refresh";

export type NavigationEventDetail = {
  source: NavigationSource;
  url: string;
};

export type NavigationListener = (detail: NavigationEventDetail) => void;

export function onNavigation(listener: NavigationListener) {
  const handle = (event: Event) => {
    listener((event as CustomEvent<NavigationEventDetail>).detail);
  };
  globalThis.addEventListener("primate:navigation-end", handle);
  return () => globalThis.removeEventListener("primate:navigation-end", handle);
}

export default function navigation_end(source: NavigationSource) {
  const detail: NavigationEventDetail = {
    source,
    url: globalThis.location.href,
  };
  globalThis.dispatchEvent(new CustomEvent("primate:navigation-end", {
    detail,
  }));
}
