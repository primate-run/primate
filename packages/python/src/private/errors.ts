import server from "@primate/core/server";
import error from "@rcompat/error";

const PACKAGE = "primate-run";
const t = error.template;

function only_route_files() {
  return t`python: only route files are supported`;
}
function pkg_not_found() {
  const command = `pip install ${PACKAGE}~=${server.TAG}.0`;
  return t`package not found, run ${command}`;
}
function pkg_mismatch(major: number, minor: number) {
  const range = `~> ${server.TAG}.x`;
  const version = `${major}.${minor}.x`;
  return t`${PACKAGE} package version ${version} not in range ${range}`;
}

const errors = error.coded({
  only_route_files,
  pkg_not_found,
  pkg_mismatch,
});

export type Code = keyof typeof errors;
const Code = Object.fromEntries(
  Object.keys(errors).map(k => [k, k])) as { [K in Code]: K };
const coded_errors = Object.assign(errors, { Code });

export default coded_errors;
