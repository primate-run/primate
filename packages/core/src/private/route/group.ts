import canonical from "#route/canonical";

const group_pattern = /^\([A-Za-z0-9_-]+\)$/u;

const segments = (path: string) => path.split("/").filter(Boolean);

function is_route_group(segment: string) {
  return group_pattern.test(segment);
}

function resembles_route_group(segment: string) {
  return segment.startsWith("(") || segment.endsWith(")");
}

function route_path(path: string) {
  return canonical(segments(path)
    .filter(segment => !group.is_route_group(segment))
    .join("/"));
}

function route_pattern(path: string) {
  const parts = segments(path)
    .filter(segment => !group.is_route_group(segment))
    .map(segment => segment.startsWith("[") ? segment : canonical(segment));
  if (parts.at(-1) === "index" && parts.at(-2) !== "index") parts.pop();
  return parts.join("/");
}

function route_group(path: string): string | undefined {
  const parts = segments(path);
  const index = parts.findLastIndex(group.is_route_group);
  return index === -1 ? undefined : parts.slice(0, index + 1).join("/");
}

function group_entrypoint(name: string) {
  const hex = [...new TextEncoder().encode(name)]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
  return `group-${hex}`;
}

function route_key(path: string) {
  const parts = segments(group.route_path(path));
  if (parts.at(-1) === "index" && parts.at(-2) !== "index") parts.pop();
  return `/${parts.map(segment => {
    if (segment.startsWith("[[...")) return "[[...]]";
    if (segment.startsWith("[...")) return "[...]";
    if (segment.startsWith("[[")) return "[[]]";
    if (segment.startsWith("[")) return "[]";
    return segment;
  }).join("/")}`;
}

function route_id(path: string) {
  const parts = segments(group.route_path(path));
  if (parts.at(-1) === "index" && parts.at(-2) !== "index") parts.pop();
  return `/${parts.join("/")}`;
}

// Special bindings belong to their physical/logical scope, including groups.
function special_id(path: string) {
  return `/${canonical(segments(path).join("/"))}`;
}

const group = {
  group_entrypoint,
  is_route_group,
  resembles_route_group,
  route_group,
  route_id,
  route_key,
  route_pattern,
  route_path,
  special_id,
};

export default group;
