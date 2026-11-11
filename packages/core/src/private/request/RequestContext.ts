import type RequestContextStore from "#request/RequestContextStore";
import is from "@rcompat/is";

export default class RequestContext {
  #context: RequestContextStore;

  constructor(context: RequestContextStore) {
    this.#context = context;
  }

  has(key: string): boolean {
    return this.#context.has(key);
  }

  try<T>(key: string): T | undefined {
    return this.#context.try<T>(key);
  }

  get<T>(key: string): T {
    return this.#context.get<T>(key);
  }

  set<T>(
    key: string,
    value: T | ((previous: T | undefined) => T),
  ): RequestContext {
    if (is.function(value)) {
      this.#context.update<T>(
        key,
        value as (previous: T | undefined) => T,
      );
    } else {
      this.#context.set(key, value);
    }
    return this;
  }

  delete(key: string): RequestContext {
    this.#context.delete(key);
    return this;
  }
}
