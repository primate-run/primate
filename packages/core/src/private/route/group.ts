const group_pattern = /^\([A-Za-z0-9_-]+\)$/u;

const segments = (path: string) => path.split("/").filter(Boolean);

export function is_route_group(segment: string) {
  return group_pattern.test(segment);
}

export function resembles_route_group(segment: string) {
  return segment.startsWith("(") || segment.endsWith(")");
}

export function route_path(path: string) {
  return segments(path).filter(segment => !is_route_group(segment)).join("/");
}

export function route_group(path: string): string | undefined {
  const parts = segments(path);
  const index = parts.findLastIndex(is_route_group);
  return index === -1 ? undefined : parts.slice(0, index + 1).join("/");
}

export function group_entrypoint(group: string) {
  const hex = [...new TextEncoder().encode(group)]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
  return `group-${hex}`;
}

export function route_key(path: string) {
  const parts = segments(route_path(path));
  if (parts.at(-1) === "index" && parts.at(-2) !== "index") parts.pop();
  return `/${parts.map(segment => {
    if (segment.startsWith("[[...")) return "[[...]]";
    if (segment.startsWith("[...")) return "[...]";
    if (segment.startsWith("[[")) return "[[]]";
    if (segment.startsWith("[")) return "[]";
    return segment;
  }).join("/")}`;
}
