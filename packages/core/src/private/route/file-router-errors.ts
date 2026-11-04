import error from "@rcompat/error";

const t = error.template;

function double_route(route: string, files: string[] = []) {
  return t`double route ${route}: ${files.join(", ")}`;
}

function route_collision(route: string, files: string[]) {
  return t`route collision at ${route}: ${files.join(", ")}`;
}

function optional_route(route: string) {
  return t`optional routes must be leaves ${route}`;
}

function rest_route(route: string) {
  return t`rest routes must be leaves ${route}`;
}

function double_param(param: string) {
  return t`double param ${param}`;
}

function invalid_group(group: string) {
  return t`invalid virtual route group ${group}`;
}

function group_collision(path: string, files: string[]) {
  return t`virtual route group collision at ${path}: ${files.join(", ")}`;
}

const errors = error.coded({
  double_route,
  route_collision,
  optional_route,
  rest_route,
  double_param,
  invalid_group,
  group_collision,
});
const Code = Object.fromEntries(
  Object.keys(errors).map(key => [key, key]),
);
const coded_errors = Object.assign(errors, { Code });

export default coded_errors;
