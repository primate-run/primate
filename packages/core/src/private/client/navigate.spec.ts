import assets from "#client/assets";
import type Data from "#client/Data";
import { DEFERRED_MIME } from "#deferred";
import navigate from "#client/navigate";
import navigation_event from "#client/navigation-event";
import root from "#client/root";
import submit from "#client/submit";
import transport from "#client/transport";
import test from "@rcompat/test";
import is from "@rcompat/is";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => resolve = done);
  return { promise, resolve };
}

const data = {
  assets: [],
  csr: true,
  frontend: "test",
  mode: "production",
  modules: {},
  partition: "next",
  request: {
    path: {},
    query: {},
    url: new URL("https://primate.run/next"),
  },
  ssr: false,
  view: "Next",
} as Data;

test.case("begin aborts the preceding navigation", assert => {
  const first = navigate.begin();
  const signal = navigate.signal(first);
  assert(signal.aborted).false();

  const second = navigate.begin();
  assert(signal.aborted).true();
  navigate.finish(second);
});

const refresh_test = "refreshes coalesce and survive foreground interruptions";
test.case(refresh_test, async assert => {
  const originals = {
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    end: navigation_event.end,
    location: Object.getOwnPropertyDescriptor(globalThis, "location"),
    refetch: transport.refetch,
    same: root.same,
    update: root.update,
  };
  const requests: Array<{
    resolve: () => void;
    signal: AbortSignal | null | undefined;
    url: string;
  }> = [];
  let completions = 0;
  navigation_event.end = () => { completions++; };
  Object.assign(root, { same: () => true, update: () => undefined });
  transport.refetch = async (url, init = {}) => await new Promise(resolve => {
    requests.push({
      url: url.toString(),
      signal: init.signal,
      resolve: () => resolve({
        redirected: false,
        requested: new URL(url, "https://primate.run"),
        response: Response.json(data, {
          headers: { "Primate-Response": "view" },
        }),
      }),
    });
  });
  Object.defineProperties(globalThis, {
    document: {
      configurable: true,
      value: { scrollingElement: { scrollTop: 0 } },
    },
    location: {
      configurable: true,
      value: new URL("https://primate.run/current"),
    },
  });

  try {
    const first = navigate.refresh();
    const queued = navigate.refresh();
    assert(navigate.refresh() === queued).true();
    assert(requests.length).equals(1);

    const foreground = navigate.begin();
    assert(requests[0].signal?.aborted).true();
    assert(navigate.refresh() === queued).true();
    navigate.finish(foreground);
    assert(requests.length).equals(2);

    const next = navigate.begin();
    assert(requests[1].signal?.aborted).true();
    const last = navigate.refresh();
    navigate.finish(next);
    assert(requests.length).equals(3);

    requests[0].resolve();
    requests[1].resolve();
    requests[2].resolve();
    assert(await first).false();
    assert(await queued).false();
    assert(await last).true();
    assert(completions).equals(1);
    assert(requests.map(request => request.url)).equals([
      "/current", "/current", "/current",
    ]);
  } finally {
    navigation_event.end = originals.end;
    Object.assign(root, { same: originals.same, update: originals.update });
    transport.refetch = originals.refetch;
    for (const name of ["document", "location"] as const) {
      const descriptor = originals[name];
      if (is.undefined(descriptor)) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  }
});

test.case("superseding a stream aborts its deferred prop", async assert => {
  const originals = {
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    location: Object.getOwnPropertyDescriptor(globalThis, "location"),
    refetch: transport.refetch,
    same: root.same,
    update: root.update,
  };
  let aborted = false;
  let later: Promise<unknown> | undefined;

  Object.assign(root, {
    same: () => true,
    update(next: Data) {
      later = (next.props as Record<string, unknown>).later as Promise<unknown>;
    },
  });
  transport.refetch = async (_input, init = {}) => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`${JSON.stringify({
          type: "view",
          data: { ...data, props: { later: null } },
          deferred: [{ id: 0, index: 0, key: "later" }],
        })}\n`));
        init.signal?.addEventListener("abort", () => {
          aborted = true;
          controller.error(new DOMException("Aborted", "AbortError"));
        });
      },
    });
    return {
      redirected: false,
      requested: new URL("https://primate.run/next"),
      response: new Response(body, { headers: {
        "Content-Type": DEFERRED_MIME,
        "Primate-Response": "view",
      } }),
    };
  };
  Object.defineProperties(globalThis, {
    document: {
      configurable: true,
      value: { scrollingElement: { scrollTop: 0 } },
    },
    location: {
      configurable: true,
      value: new URL("https://primate.run/current"),
    },
  });

  try {
    const operation = navigate.begin();
    const result = await navigate.goto(
      new URL("https://primate.run/next"),
      false,
      undefined,
      operation,
    );
    assert(result).equals("completed");
    assert(later).defined();

    const superseding = navigate.begin();
    assert(aborted).true();
    try {
      await later;
      assert().fail("aborted deferred prop should reject");
    } catch (error) {
      assert((error as Error).name).equals("AbortError");
    }
    navigate.finish(superseding);
  } finally {
    Object.assign(root, { same: originals.same, update: originals.update });
    transport.refetch = originals.refetch;
    for (const name of ["document", "location"] as const) {
      const descriptor = originals[name];
      if (is.undefined(descriptor)) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  }
});

test.case("superseded form stops after deferred disposal", async assert => {
  const dispose_entered = deferred();
  const dispose_release = deferred();
  const target = new EventTarget();
  const events: unknown[] = [];
  let activated = 0;
  let discarded = 0;
  let mounted = 0;
  const originals = {
    activate: assets.activate,
    addEventListener: Object.getOwnPropertyDescriptor(
      globalThis, "addEventListener"),
    discard: assets.discard,
    dispatchEvent: Object.getOwnPropertyDescriptor(globalThis, "dispatchEvent"),
    dispose: root.dispose,
    compatible: root.compatible,
    location: Object.getOwnPropertyDescriptor(globalThis, "location"),
    mount: root.mount,
    prepare: assets.prepare,
    refetch: transport.refetch,
    removeEventListener: Object.getOwnPropertyDescriptor(
      globalThis, "removeEventListener"),
    same: root.same,
  };

  Object.assign(assets, {
    activate: () => activated++,
    discard: () => discarded++,
    prepare: async () => ({} as never),
  });
  Object.assign(root, {
    async dispose() {
      dispose_entered.resolve();
      await dispose_release.promise;
    },
    mount: async () => { mounted++; },
    compatible: () => false,
    same: () => false,
  });
  transport.refetch = async () => ({
    redirected: false,
    requested: new URL("https://primate.run/next"),
    response: Response.json(data, {
      headers: { "Primate-Response": "view" },
    }),
  });
  Object.defineProperties(globalThis, {
    addEventListener: {
      configurable: true,
      value: target.addEventListener.bind(target),
    },
    dispatchEvent: {
      configurable: true,
      value: target.dispatchEvent.bind(target),
    },
    location: {
      configurable: true,
      value: new URL("https://primate.run/current"),
    },
    removeEventListener: {
      configurable: true,
      value: target.removeEventListener.bind(target),
    },
  });

  const unsubscribe = navigation_event.after(event => events.push(event));
  try {
    const response = submit("/next", undefined, "POST");
    await dispose_entered.promise;
    const superseding = navigate.begin();
    dispose_release.resolve();
    await response;
    navigate.finish(superseding);

    assert(activated).equals(0);
    assert(discarded).equals(1);
    assert(mounted).equals(0);
    assert(events).equals([]);
  } finally {
    unsubscribe();
    Object.assign(assets, {
      activate: originals.activate,
      discard: originals.discard,
      prepare: originals.prepare,
    });
    Object.assign(root, {
      dispose: originals.dispose,
      compatible: originals.compatible,
      mount: originals.mount,
      same: originals.same,
    });
    transport.refetch = originals.refetch;
    for (const name of [
      "addEventListener",
      "dispatchEvent",
      "location",
      "removeEventListener",
    ] as const) {
      const descriptor = originals[name];
      if (is.undefined(descriptor)) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  }
});

test.case("superseded update does not complete after mount", async assert => {
  const mount_entered = deferred();
  const mount_release = deferred();
  const originals = {
    activate: assets.activate,
    compatible: root.compatible,
    dispose: root.dispose,
    mount: root.mount,
    prepare: assets.prepare,
    same: root.same,
  };

  Object.assign(assets, {
    activate: () => undefined,
    prepare: async () => ({} as never),
  });
  Object.assign(root, {
    dispose: async () => undefined,
    compatible: () => false,
    async mount() {
      mount_entered.resolve();
      await mount_release.promise;
    },
    same: () => false,
  });

  try {
    const operation = navigate.begin();
    const updating = navigate.update(data, () => navigate.active(operation));
    await mount_entered.promise;
    const superseding = navigate.begin();
    mount_release.resolve();

    assert(await updating).false();
    navigate.finish(superseding);
  } finally {
    Object.assign(assets, {
      activate: originals.activate,
      prepare: originals.prepare,
    });
    Object.assign(root, {
      dispose: originals.dispose,
      compatible: originals.compatible,
      mount: originals.mount,
      same: originals.same,
    });
  }
});

test.case("compatible group navigation prepares assets", async assert => {
  const calls: string[] = [];
  const grouped = { ...data, group: "account" };
  const originals = {
    activate: assets.activate,
    compatible: root.compatible,
    dispose: root.dispose,
    group: root.group,
    mount: root.mount,
    prepare: assets.prepare,
    same: root.same,
    update: root.update,
  };

  Object.assign(assets, {
    activate: () => calls.push("activate"),
    prepare: async () => {
      calls.push("prepare");
      return {} as never;
    },
  });
  Object.assign(root, {
    compatible: () => true,
    dispose: async () => { calls.push("dispose"); },
    group: () => "account",
    mount: async () => { calls.push("mount"); },
    same: () => false,
    update: () => { calls.push("update"); },
  });

  try {
    assert(await navigate.update(grouped)).true();
    assert(calls).equals(["prepare", "activate", "update"]);
  } finally {
    Object.assign(assets, {
      activate: originals.activate,
      prepare: originals.prepare,
    });
    Object.assign(root, {
      compatible: originals.compatible,
      dispose: originals.dispose,
      group: originals.group,
      mount: originals.mount,
      same: originals.same,
      update: originals.update,
    });
  }
});
