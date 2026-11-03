import type { ClientModules } from "#client/Data";

type Subscriber = (modules: ClientModules) => void;

let current: ClientModules = {};
const subscribers = new Set<Subscriber>();

function get(): ClientModules {
  return current;
}

function set(modules: ClientModules): void {
  current = modules;
  for (const subscriber of subscribers) subscriber(modules);
}

function subscribe(subscriber: Subscriber): () => void {
  subscribers.add(subscriber);
  return () => { subscribers.delete(subscriber); };
}

const modules = { get, set, subscribe };

export default modules;
