import type Data from "#client/Data";
import is from "@rcompat/is";

type Result = { data: Data | undefined } | { error: unknown };

const state = globalThis as typeof globalThis & {
  __primate_client_hydration__?: WeakMap<Document, Result>;
};
const cache = state.__primate_client_hydration__ ??=
  new WeakMap<Document, Result>();

function read(): Data | undefined {
  const current = cache.get(document);
  if (is.defined(current)) {
    if ("error" in current) throw current.error;
    return current.data;
  }

  try {
    const text = document.getElementById("hydration")?.textContent;
    const data = is.undefined(text) ? undefined : JSON.parse(text) as Data;
    cache.set(document, { data });
    return data;
  } catch (error) {
    cache.set(document, { error });
    throw error;
  }
}

const hydration = { read };

export default hydration;
