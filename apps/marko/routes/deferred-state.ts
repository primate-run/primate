import response from "primate/response";
import route from "primate/route";

type DeferredGlobal = typeof globalThis & {
  resolveDeferredState?: (value: string) => void;
};

export default route({
  get() {
    const later = new Promise<string>(done => {
      (globalThis as DeferredGlobal).resolveDeferredState = done;
    });
    return response.page({ later: response.defer(later) });
  },
});
