import is from "@rcompat/is";

function merge_headers(...sources: (HeadersInit | undefined)[]) {
  const merged = new Headers();

  for (const source of sources) {
    if (is.undefined(source)) continue;
    const next = new Headers(source);
    const names = new Set(next.keys());
    for (const name of names) merged.delete(name);
    for (const [name, value] of next) {
      if (name !== "set-cookie") merged.append(name, value);
    }
    for (const value of next.getSetCookie()) {
      merged.append("set-cookie", value);
    }
  }

  return merged;
}

export default merge_headers;
