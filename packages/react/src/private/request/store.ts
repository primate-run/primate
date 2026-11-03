import type { RequestView } from "@primate/core";

let current: RequestView;
const subscribers = new Set<() => void>();

const set = (value: RequestView) => {
  current = value;
  subscribers.forEach(fn => fn());
};

const get = () => current;

const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
};

const store = { get, set, subscribe };

export default store;
