import navigate from "#client/navigate";
import type { ShallowUpdater, Updater } from "#client/root";
import root from "#client/root";
import storage from "#client/storage";
import submit from "#client/submit";
import http from "@rcompat/http";
import type { Dict } from "@rcompat/type";

let booted = false;

export default <T extends Dict>(
  frontend: string,
  u: Updater<T>,
  shallow: ShallowUpdater,
) => {
  root.set(u, shallow, frontend);

  if (booted) return;
  booted = true;

  const { location, history } = globalThis;
  storage.mark();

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

  globalThis.addEventListener("popstate", event => {
    const movement = storage.move(event.state);
    if (movement !== undefined) {
      const restored = movement.direction === "back"
        ? storage.back()
        : storage.forward();
      const scrollTop = restored?.scrollTop ?? 0;
      if (movement.same_view) {
        navigate.shallow(globalThis.location);
        location.hash !== ""
          ? navigate.scroll_hash(location.hash)
          : globalThis.scrollTo(0, scrollTop);
        return;
      }
      navigate.goto(globalThis.location, false,
        () => globalThis.scrollTo(0, scrollTop));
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

    navigate.goto(globalThis.location, false,
      () => globalThis.scrollTo(0, scrollTop ?? 0));
  });

  globalThis.addEventListener("click", event => {
    const target = (event.target as HTMLElement).closest("a");
    if (target?.tagName === "A" && target.href !== "") {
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
