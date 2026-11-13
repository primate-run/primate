import is from "@rcompat/is";

const brand = Symbol("response.defer");

type DeferredPromise<T> = Promise<T> & { readonly [brand]: true };
export type ResponseDeferred<T> = T | Promise<T>;

function defer<T>(value: T | PromiseLike<T>): ResponseDeferred<Awaited<T>> {
  const promise = Promise.resolve(value)
    .then(result => result) as DeferredPromise<Awaited<T>>;
  Object.defineProperty(promise, brand, { value: true });
  // The frontend may still be loading layouts when this rejects. Observe it
  // now without changing the promise consumed by SSR or the response stream.
  void promise.catch(() => undefined);
  return promise;
}

function is_deferred(value: unknown): value is DeferredPromise<unknown> {
  return is.promise(value) && brand in value;
}

defer.is = is_deferred;

export default defer;
