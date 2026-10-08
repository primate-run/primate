import route from "primate/route";

type DeferredGlobal = typeof globalThis & {
  resolveDeferredState?: (value: string) => void;
};

export default route({
  get() {
    const state = globalThis as DeferredGlobal;
    state.resolveDeferredState?.("ready");
    delete state.resolveDeferredState;
    return null;
  },
});
