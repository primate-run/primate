import type RequestBag from "#request/RequestBag";
import type RequestBody from "#request/RequestBody";
import type RequestContext from "#request/RequestContext";
import type RequestContextStore from "#request/RequestContextStore";
import type RequestView from "#request/RequestView";
import type sContext from "#request/sContext";
import type { Method } from "@rcompat/http";
import type { Dict } from "@rcompat/type";

type RequestFacade = {
  [sContext]: RequestContextStore;
  method: Method;
  body: RequestBody;
  cookies: RequestBag;
  context: RequestContext;
  forward(to: string, headers?: Dict<string>): Promise<Response>;
  headers: RequestBag;
  original: Request;
  path: RequestBag;
  query: RequestBag;
  target: string; // pathname + querystring
  url: URL;

  /** @deprecated Use `request.context.has()`. */
  has(key: string): boolean;
  /** @deprecated Use `request.context.try()`. */
  try<T>(key: string): T | undefined;
  /** @deprecated Use `request.context.get()`. */
  get<T>(key: string): T;
  /** @deprecated Use `request.context.set()`. */
  set<T>(key: string, value: T | ((prev: T | undefined) => T)): RequestFacade;
  /** @deprecated Use `request.context.delete()`. */
  delete(key: string): RequestFacade;

  toJSON(): RequestView;
};

export { RequestFacade as default };
