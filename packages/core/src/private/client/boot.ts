import navigate from "#client/navigate";
import navigation_event from "#client/navigation-event";
import type { ShallowUpdater, Updater } from "#client/root";
import root from "#client/root";
import storage from "#client/storage";
import submit from "#client/submit";
import http from "@rcompat/http";
import type { Dict } from "@rcompat/type";
import is from "@rcompat/is";

const intercept_link = (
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

type FormSubmission = {
  body?: BodyInit;
  method: "get" | "post";
  target: string;
};

const form_value = (value: FormDataEntryValue) =>
  is.string(value) ? value : value.name;

const form_submission = (
  form: HTMLFormElement,
  submitter: HTMLElement | null,
): FormSubmission | undefined => {
  const override = submitter as HTMLButtonElement | HTMLInputElement | null;
  const target = override?.hasAttribute("formtarget") === true
    ? override.formTarget
    : form.target;
  if (target !== "" && target.toLowerCase() !== "_self") return;

  const action = override?.hasAttribute("formaction") === true
    ? override.formAction
    : form.action;
  const url = new URL(action, globalThis.location.href);
  if (url.origin !== globalThis.location.origin) return;

  const raw_method = override?.hasAttribute("formmethod") === true
    ? override.formMethod
    : form.method;
  if (raw_method.toLowerCase() === "dialog") return;
  const method = raw_method.toLowerCase() === "post" ? "post" : "get";
  const data = is.null(submitter)
    ? new FormData(form)
    : new FormData(form, submitter);

  if (method === "get") {
    const query = new URLSearchParams();
    for (const [name, value] of data) query.append(name, form_value(value));
    url.search = query.toString();
    return { method, target: url.pathname + url.search };
  }

  const raw_enctype = override?.hasAttribute("formenctype") === true
    ? override.formEnctype
    : form.enctype;
  const enctype = raw_enctype === ""
    ? http.MIME.APPLICATION_X_WWW_FORM_URLENCODED
    : raw_enctype;
  if (enctype === http.MIME.MULTIPART_FORM_DATA) {
    return { body: data, method, target: url.pathname + url.search };
  }
  if (enctype !== http.MIME.APPLICATION_X_WWW_FORM_URLENCODED) return;

  const body = new URLSearchParams();
  for (const [name, value] of data) body.append(name, form_value(value));
  return { body, method, target: url.pathname + url.search };
};

function boot<T extends Dict>(
  frontend: string,
  u: Updater<T>,
  shallow: ShallowUpdater,
  dispose?: () => void | Promise<void>,
) {
  root.set(u, shallow, frontend, dispose);

  if (!root.boot()) return;

  const { location, history } = globalThis;
  storage.mark(root.partition());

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

  let restoring_history: {
    snapshot: ReturnType<typeof storage.snapshot>;
    operation: number;
  } | undefined;
  globalThis.addEventListener("popstate", event => {
    const restoration = restoring_history;
    if (is.defined(restoration)
      && storage.matches(event.state, restoration.snapshot)
      && location.pathname + location.search === restoration.snapshot.path) {
      restoring_history = undefined;
      navigate.finish(restoration.operation);
      return;
    }
    restoring_history = undefined;
    try {
      const snapshot = storage.snapshot();
      const pending_state = event.state;
      const movement = storage.move(event.state);
      if (is.defined(movement)) {
        const restored = movement.direction === "back"
          ? storage.back()
          : storage.forward();
        const scrollTop = restored?.scrollTop ?? 0;
        if (movement.same_partition && movement.same_view) {
          navigate.shallow(globalThis.location);
          location.hash !== ""
            ? navigate.scroll_hash(location.hash)
            : globalThis.scrollTo(0, scrollTop);
          return;
        }
        const operation = navigate.begin();
        void navigate.goto(globalThis.location, false,
          () => {
            globalThis.scrollTo(0, scrollTop);
            navigation_event.end("history");
          }, operation).then(result => {
          if (result !== "failed"
            || !storage.same(history.state, pending_state)) return;
          storage.restore(snapshot);
          // Keep refreshes queued until the compensating popstate restores
          // the URL.
          restoring_history = { snapshot, operation };
          movement.direction === "back" ? history.forward() : history.back();
        }).finally(() => {
          if (restoring_history?.operation !== operation) {
            navigate.finish(operation);
          }
        });
        return;
      }

      const state = storage.peek();
      if (is.undefined(state)) return;
      const { pathname } = location;
      let { scrollTop } = state;

      if (state.stop === true) {
        storage.back();
        is.string(state.hash) && state.hash.length > 0
          ? navigate.scroll_hash(state.hash)
          : globalThis.scrollTo(0, state.scrollTop);
        return;
      }

      const back = state.pathname === pathname;
      back ? storage.back() : (scrollTop = storage.forward().scrollTop);

      void navigate.goto(globalThis.location, false, () => {
        globalThis.scrollTo(0, scrollTop ?? 0);
        navigation_event.end("history");
      });
    } finally {
      // Let a different popstate claim foreground ownership before releasing
      // the interrupted rollback, or a queued refresh could run mid-handoff.
      if (is.defined(restoration)) navigate.finish(restoration.operation);
    }
  });

  globalThis.addEventListener("click", event => {
    const target = (event.target as HTMLElement).closest("a");
    if (target?.tagName === "A" && boot.intercept_link(event, target)) {
      navigate.go(target.href, event);
    }
  });

  globalThis.addEventListener("submit", async event => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLFormElement;
    const submitter = (event as SubmitEvent).submitter ?? null;
    const submission = boot.form_submission(target, submitter);
    if (is.undefined(submission)) return;

    event.preventDefault();
    try {
      await submit(submission.target, submission.body, submission.method);
    } catch (error) {
      console.warn(error);
    }
  });
}

boot.form_submission = form_submission;
boot.intercept_link = intercept_link;

export default boot;
