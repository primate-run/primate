import type { ClientModules } from "#client/Data";

type Subscriber = (modules: ClientModules) => void;

let current: ClientModules = {};
const subscribers = new Set<Subscriber>();

export function get(): ClientModules {
  return current;
}

export function set(modules: ClientModules): void {
  current = modules;
  for (const subscriber of subscribers) subscriber(modules);
}

export function subscribe(subscriber: Subscriber): () => void {
  subscribers.add(subscriber);
  return () => { subscribers.delete(subscriber); };
}
