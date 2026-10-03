import type { PyProxy } from "pyodide/ffi";
import is from "@rcompat/is";

type DictConverter = Iterable<[
  key: string,
  value: unknown,
]>;

const dict_converter = (value: DictConverter) => Object.fromEntries(value);

export default (proxy?: PyProxy) => {
  if (is.undefined(proxy)) {
    return proxy;
  }
  return proxy.toJs({ dict_converter });
};
