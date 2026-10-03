import is from "@rcompat/is";
/**
 * Resolve a translation key from a catalog:
 * - try exact flat-key match (including keys containing dots)
 * - otherwise traverse dot-path segments
 */
export default function resolve(root: unknown, key: string): unknown {
  if (is.nullish(root)) return undefined;

  const parts = key.split(".");
  let current: any = root;

  for (const part of parts) {
    if (part === "") continue;
    if (is.nullish(current)) return undefined;

    if (is.array(current)) {
      if (!/^(0|[1-9]\d*)$/.test(part)) return undefined;
      current = current[Number(part)];
      continue;
    }

    // eslint-disable-next-line no-restricted-syntax -- preserve any indexing
    if (typeof current === "object") {
      current = current[part];
      continue;
    }

    return undefined;
  }

  return current;
}
