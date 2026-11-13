import error from "@rcompat/error";
import type { FileRef } from "@rcompat/fs";
import type http from "@rcompat/http";
import type { Method } from "@rcompat/http";
import type ParseError from "pema/ParseError";
import is from "@rcompat/is";

type MIME = typeof http.MIME;
type MIMEValue = MIME[keyof MIME];

const t = error.template;

function app_reserved_directory(directory: string) {
  return t`cannot build to ${directory}, reserved directory`;
}
function app_duplicate_module(name: string) {
  return t`module ${name} loaded twice`;
}

const APP = error.coded({
  app_reserved_directory,
  app_duplicate_module,
});

function build_missing_binary_addon() {
  return t`could not find matching binary addon`;
}
function build_missing_route(route: string, file: FileRef) {
  return t`cannot find route source for ${route} under ${file.path}`;
}
function build_live_reload_failed(filename: string, cause: Error) {
  return t`failed to live-reload ${filename}: ${cause}`;
}
function build_previous_build_exists(file: FileRef) {
  return t`${file.path} exists but does not contain a previous build`;
}
function build_no_path_schema(route: string) {
  const example = "route.with({ path: ... })";
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`route ${route} has dynamic segments but no path schema — declare a path schema in ${example} to use this route from a client`;
}
function build_body_requires_content_type() {
  const b = "contentType";
  const c = "route.with({ contentType: ..., body: ... })";
  return t`body schema requires ${b} to be set — declare a contentType in ${c}`;
}
function build_invalid_body_limit() {
  return t`body limit must be a positive safe integer in bytes`;
}
function build_unrecognized_loader(seen: string) {
  const loaders = ["file"];
  return t`unrecognised loader ${seen}; supported loaders: ${loaders}`;
}
function build_path_schema_mismatch(
  route: string,
  method: string,
  expected: string[],
  declared: string[]) {
  return t`route ${route} method ${method}:
    path schema keys [${declared.join(", ")}] do not match
    dynamic segments [${expected.join(", ")}]`;
}
function build_query_schema_key_collision(
  route: string,
  method: string,
  keys: string[],
) {
  return t`route ${route} method ${method}:
    query schema keys [${keys.join(", ")}] differ only by case`;
}
function build_reserved_entrypoints(
  conflicts: string[]) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`entrypoint name(s) reserved: ${conflicts.map(n => `"${n}"`).join(", ")}`;
}
function build_duplicate_route_page(route: string) {
  return t`multiple pages found for route ${route}`;
}
function build_sidecar_destination_invalid(destination: string) {
  return t`sidecar destination ${destination} must be a portable,
    distribution-relative path`;
}
function build_sidecar_conflict(destination: string) {
  return t`sidecar destination ${destination} declared for different sources`;
}

const BUILD = error.coded({
  build_missing_binary_addon,
  build_missing_route,
  build_live_reload_failed,
  build_previous_build_exists,
  build_no_path_schema,
  build_body_requires_content_type,
  build_invalid_body_limit,
  build_unrecognized_loader,
  build_path_schema_mismatch,
  build_query_schema_key_collision,
  build_reserved_entrypoints,
  build_duplicate_route_page,
  build_sidecar_destination_invalid,
  build_sidecar_conflict,
});

function config_file_missing() {
  return t`missing ${"config/app.ts"}`;
}
function config_file_empty(file: FileRef) {
  return t`${file.path}: empty config file`;
}
function config_file_error(file: FileRef, cause: Error) {
  return t`error in config file ${file.path}: ${cause}`;
}
function config_missing(property: string) {
  return t`${property} not configured`;
}
function config_failed_to_parse_tsconfig(path: FileRef, cause: Error) {
  return t`failed to parse tsconfig at ${path}: ${cause}`;
}
function config_migrations_autoapply_removed() {
  const option = "db.migrations.autoapply";
  const development = "primate migration apply";
  const production = "build/migrate.js apply";
  const message = [
    `${option} was removed in 0.42; apply migrations explicitly`,
    `with ${development} during development or ${production}`,
    "before production startup",
  ].join(" ");
  return t`${message}`;
}
function config_client_groups_removed() {
  return t`${"client.groups"} was renamed to ${"client.partitions"} in 0.42`;
}
function config_client_partition_default_missing() {
  return t`client partitions require a default ${"/"} route mapping`;
}
function config_client_partition_unknown(route: string, partition: string) {
  return t`client route ${route} refers to unknown partition ${partition}`;
}
function config_client_partition_route_invalid(route: string) {
  return t`invalid client partition route prefix ${route}`;
}
function config_client_partition_route_conflict(first: string, second: string) {
  return t`client partition route prefixes ${first} and ${second} conflict`;
}
function config_client_partition_prefix_invalid(
  partition: string,
  prefix: string,
) {
  return t`invalid asset prefix ${prefix} for client partition ${partition}`;
}
function config_client_partition_prefix_conflict(
  first: string,
  second: string,
  prefix: string,
) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`client partitions ${first} and ${second} use the same asset prefix ${prefix}`;
}

const CONFIG = error.coded({
  config_file_missing,
  config_missing,
  config_file_empty,
  config_file_error,
  config_failed_to_parse_tsconfig,
  config_migrations_autoapply_removed,
  config_client_groups_removed,
  config_client_partition_default_missing,
  config_client_partition_unknown,
  config_client_partition_route_invalid,
  config_client_partition_route_conflict,
  config_client_partition_prefix_invalid,
  config_client_partition_prefix_conflict,
});

function frontend_missing(view: string, module?: string) {
  if (is.undefined(module)) return t`no frontend for ${view}`;
  const pkg_name = `@primate/${module}`;
  return t`no frontend for ${view}, did you configure ${pkg_name}?`;
}
function frontend_missing_app_js() {
  return t`could not find ${"app.js"} in assets`;
}

const FRONTEND = error.coded({
  frontend_missing,
  frontend_missing_app_js,
});

function request_unsupported_mime(path: string, mime: string) {
  return t`${path}: unsupported MIME type ${mime}`;
}
function request_unparsable_mime(path: string, mime: string, cause: Error) {
  return t`${path}: unparsable MIME type ${mime} (${cause})`;
}
function request_body_already_parsed() {
  return t`body is already parsed`;
}
function request_body_too_large(limit: number) {
  return t`request body exceeds ${limit} bytes`;
}
function request_bag_missing_key(bag: string, key: string) {
  return t`${bag} has no key ${key}`;
}
function request_content_type_mismatch(expected: MIMEValue, actual: string) {
  return t`content-type mismatch: expected ${expected}, got ${actual}`;
}

const REQUEST = error.coded({
  request_unsupported_mime,
  request_unparsable_mime,
  request_body_already_parsed,
  request_body_too_large,
  request_bag_missing_key,
  request_content_type_mismatch,
});

function response_invalid_body(body: string) {
  return t`invalid body ${body} returned from route`;
}
function response_page_context_missing() {
  return t`${"response.page"} requires a route context`;
}
function response_page_missing(route: string) {
  return t`no page found for route ${route}`;
}

const RESPONSE = error.coded({
  response_invalid_body,
  response_page_context_missing,
  response_page_missing,
});

function hook_route_functions_not_allowed(file: string) {
  return t`${file}: route functions may not be used inside +hook files`;
}
function hook_not_allowed(file: string) {
  return t`${file}: hook functions may only be used inside +hook files`;
}
function hook_unused(file: string) {
  return t`${file}: did not register any hooks (call hook(...))`;
}
function hook_reused_next() {
  return t`hook called next() more than once`;
}
const advice = "return next(request);";
function hook_no_return() {
  return t`hook called next() without returning; did you forget ${advice}?`;
}
function hook_bad_return() {
  return t`hook must return a response-like value or ${advice}`;
}

const HOOK = error.coded({
  hook_route_functions_not_allowed,
  hook_not_allowed,
  hook_unused,
  hook_reused_next,
  hook_no_return,
  hook_bad_return,
});

function session_missing_id() {
  return t`session store must have a session_id field`;
}
function session_id_string() {
  return t`session store session_id must be a string type`;
}
function session_id_data() {
  return t`both ${"id"} and ${"data"} must be defined or undefined`;
}
function session_handle_unavailable() {
  return t`session handle not available in this context`;
}

const SESSION = error.coded({
  session_missing_id,
  session_id_string,
  session_id_data,
  session_handle_unavailable,
});

function target_missing(target: string, targets: string[]) {
  return t`no target ${target}, available targets ${targets}`;
}
function target_duplicate(target: string) {
  return t`cannot add target ${target} twice`;
}

const TARGET = error.coded({
  target_missing,
  target_duplicate,
});

function route_missing_method(route: string, method: Method) {
  return t`${route} has no method ${method}`;
}
function route_invalid_special_file(route: string) {
  return t`${route} is not a valid special file`;
}
function route_invalid_parameter(route: string, parameter: string) {
  return t`${route} has an invalid parameter ${parameter}`;
}
function route_invalid_characters(route: string, regexp: RegExp) {
  return t`${route} may only contain any of ${regexp.source.slice(1, -1)}`;
}

const ROUTE = error.coded({
  route_missing_method,
  route_invalid_special_file,
  route_invalid_parameter,
  route_invalid_characters,
});

function view_missing(view: string) {
  return t`no view ${view}`;
}
function view_missing_default_export(view: string) {
  return t`${view} must export a default component`;
}
function view_duplicate_extension(extension: string) {
  return t`duplicate file extension ${extension}`;
}
function view_error(view: string, cause: Error) {
  return t`${view} error: ${cause}`;
}

const VIEW = error.coded({
  view_missing,
  view_missing_default_export,
  view_duplicate_extension,
  view_error,
});

function env_invalid_schema(cause: ParseError) {
  const issues = cause.issues
    .map(i => `  ${i.path.replace(/^\//, "")}: ${i.message}`)
    .join("\n");
  return t`environment variables failed validation:\n${issues}`;
}
function env_missing_key(key: string) {
  return t`environment variable ${key} is not defined`;
}

const ENV = error.coded({
  env_invalid_schema,
  env_missing_key,
});

function openapi_no_operation_for(method: Method, path: string) {
  return t`no operation for ${path} (${method}`;
}

const OPENAPI = error.coded({
  openapi_no_operation_for,
});

function bag_value_missing(key: string) {
  return t`missing bag value for ${key}`;
}

const BAG = error.coded({
  bag_value_missing,
});

const errors = {
  ...APP,
  ...BUILD,
  ...CONFIG,
  ...FRONTEND,
  ...ROUTE,
  ...REQUEST,
  ...RESPONSE,
  ...HOOK,
  ...SESSION,
  ...TARGET,
  ...VIEW,
  ...ENV,
  ...OPENAPI,
  ...BAG,
};

export type Code = keyof typeof errors;

const coded_errors = Object.assign(errors, { Code: error.names(errors) });

export default coded_errors;
