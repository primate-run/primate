import type { Dict } from "@rcompat/type";
import type { PyProxy } from "pyodide/ffi";
import is from "@rcompat/is";

type DictConverter = Iterable<[
  key: string,
  value: unknown,
]>;

const dict_converter = (value: DictConverter) => Object.fromEntries(value);

const normalize = (response: Dict | Map<string, unknown>) =>
  is.map(response) ? Object.fromEntries(response.entries()) : response;

const recursively_convert = (input: Dict) => {
  return Object.fromEntries(Object.entries(input).map(([k, o]) => {
    if (is.defined((o as Dict).toJs)) {
      return [k, (o as PyProxy).toJs({ dict_converter })];
    }
    return [k, o];
  }));
};

const qualify = (response: PyProxy, destroy = true) => {
  if (is.defined(response.toJs as any)) {
    const py_proxy = response;
    const converted = py_proxy.toJs({ dict_converter });
    destroy && py_proxy.destroy();
    return converted;
  }

  // eslint-disable-next-line no-restricted-syntax -- preserve null semantics
  if (typeof response === "object") {
    return recursively_convert(response);
  }
  return response;
};

export default function unwrap(response: PyProxy) {
  return normalize(qualify(response));
}

/*export const unwrap_async = (response: PyProxy) =>
  normalize(qualify(response, false));*/
