import navigate from "#client/navigate";
import type { ShallowUpdater, Updater } from "#client/root";
import root from "#client/root";
import storage from "#client/storage";
import submit from "#client/submit";
import http from "@rcompat/http";
import type { Dict } from "@rcompat/type";

export const intercept_link = (
  event: MouseEvent,
  target: HTMLAnchorElement,
) => !event.defaultPrevented
  && event.button === 0
  && !event.metaKey
  && !event.ctrlKey
  && !event.shiftKey
  && !event.altKey
  && (target.target === "" || target.target.toLowerCase() === "_self")
  && !target.hasAttribute("download")
  && target.href !== "";

export default <T extends Dict>(
  frontend: string,
  u: Updater<T>,
  shallow: ShallowUpdater,
  dispose?: () => void | Promise<void>,
) => {
  root.set(u, shallow, frontend, dispose);

  if (!root.boot()) return;

  const { location, history } = globalThis;
  storage.mark(root.group());

  if (document.contentType === "application/json") {
    location.reload();
    return;
  }

  globalThis.addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
  });

  globalThis.addEventListener("load", _ => {
    history.scrollRestoration = "manual";
    if (location.hash !== "") navigate.scroll_hash(location.hash);
  });

  globalThis.addEventListener("beforeunload", _ => {
    history.scrollRestoration = "auto";
  });

  let restoring_history:
    ReturnType<typeof storage.snapshot> | undefined;
  globalThis.addEventListener("popstate", event => {
    if (restoring_history !== undefined
      && storage.matches(event.state, restoring_history)) {
      restoring_history = undefined;
      return;
    }
    restoring_history = undefined;
    const snapshot = storage.snapshot();
    const pending_state = event.state;
    const movement = storage.move(event.state);
    if (movement !== undefined) {
      const restored = movement.direction === "back"
        ? storage.back()
        : storage.forward();
      const scrollTop = restored?.scrollTop ?? 0;
      if (movement.same_group && movement.same_view) {
        navigate.shallow(globalThis.location);
        location.hash !== ""
          ? navigate.scroll_hash(location.hash)
          : globalThis.scrollTo(0, scrollTop);
        return;
      }
      void navigate.goto(globalThis.location, false,
        () => globalThis.scrollTo(0, scrollTop)).then(result => {
        if (result !== "failed"
          || !storage.same(history.state, pending_state)) return;
        storage.restore(snapshot);
        restoring_history = snapshot;
        movement.direction === "back" ? history.forward() : history.back();
      });
      return;
    }

    const state = storage.peek() ?? { scrollTop: 0 };
    const { pathname } = location;
    let { scrollTop } = state;

    if (state.stop) {
      storage.back();
      state.hash
        ? navigate.scroll_hash(state.hash)
        : globalThis.scrollTo(0, state.scrollTop);
      return;
    }

    const back = state.pathname === pathname;
    back ? storage.back() : (scrollTop = storage.forward().scrollTop);

    void navigate.goto(globalThis.location, false,
      () => globalThis.scrollTo(0, scrollTop ?? 0));
  });

  globalThis.addEventListener("click", event => {
    const target = (event.target as HTMLElement).closest("a");
    if (target?.tagName === "A" && intercept_link(event, target)) {
      navigate.go(target.href, event);
    }
  });

  globalThis.addEventListener("submit", async event => {
    event.preventDefault();
    const target = event.target as HTMLFormElement;
    const { enctype } = target;
    const action = target.getAttribute("action") ?? location.href;
    const url = new URL(action, location.href);
    const submitter = (event as SubmitEvent).submitter;
    const data = submitter === null
      ? new FormData(target)
      : new FormData(target, submitter);
    const form = enctype === http.MIME.MULTIPART_FORM_DATA
      ? data
      : new URLSearchParams(data as any);
    try {
      await submit(url.pathname, form, target.method);
    } catch (error) {
      console.warn(error);
    }
  });
};
