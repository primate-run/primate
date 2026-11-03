import error from "@rcompat/error";

const t = error.template;

function double_route(route: string) {
  return t`double route ${route}`;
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
