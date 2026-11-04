import type { RequestContentType } from "@primate/core";
import borrow from "@primate/python/borrow";
import helpers from "@primate/python/helpers";
import pyodide from "@primate/python/pyodide";
import to_request from "@primate/python/to-request";
import to_response from "@primate/python/to-response";
import is from "@rcompat/is";
import type { PyodideAPI } from "pyodide";

type RouteEntry = { verb: string; content_type: RequestContentType | "" };
type PackageSource = string | { data: string; filename: string };

const messageCallback = () => { };
let _micropip: Promise<any> | null = null;
const installed = new Set<string>();

async function load_micropip(python: PyodideAPI) {
  if (!_micropip) {
    _micropip = (async () => {
      await python.loadPackage("micropip", { messageCallback });
      return python.pyimport("micropip");
    })();
  }
  return _micropip;
}

async function load_package(micropip: any, pkg: string) {
  if (installed.has(pkg)) return;
  await micropip.install(pkg, { messageCallback });
  installed.add(pkg);
}

function base642bytes(value: string) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function load_primate_run(
  python: PyodideAPI,
  micropip: any,
  source: PackageSource,
) {
  if (is.string(source)) return load_package(micropip, source);

  const path = `/tmp/${source.filename}`;
  const target = `emfs:${path}`;
  python.FS.writeFile(path, base642bytes(source.data));
  python.FS.writeFile(
    "/tmp/primate-run-source",
    new TextEncoder().encode(target),
  );
  return load_package(micropip, target);
}

function wrap_session(session: any) {
  if (!session) return null;
  return {
    get id() { return session.id; },
    get exists() { return session.exists; },
    create(initial: any) { return session.create(borrow(initial)); },
    get() { return session.get(); },
    try_get() { return session.try(); },
    set(data: any) { return session.set(borrow(data)); },
    destroy() { return session.destroy(); },
  };
}

function wrap_i18n(i18n: any) {
  if (!i18n) return null;
  return {
    get locale() { return i18n.locale.get(); },
    t(key: string, params?: string) {
      if (!params) return i18n(key);
      return i18n(key, JSON.parse(params));
    },
    set(locale: string) { i18n.locale.set(locale); },
  };
}

async function get_entries(python: PyodideAPI, route_id: string): Promise<RouteEntry[]> {
  const result = python.runPython(`
    [{"verb": verb, "content_type": entry["content_type"] or ""}
     for verb, entry in Route.registry(${JSON.stringify(route_id)}).items()]
  `).toJs({ dict_converter: Object.fromEntries });

  return result.map((e: any) => ({
    verb: String(e.verb),
    content_type: String(e.content_type) as RequestContentType | "",
  }));
}

export default async function wrapper(
  source: string,
  packages: string[],
  primate_run: PackageSource,
  id: string,
  context: { i18n?: any; session?: any } = {},
): Promise<Record<string, (request: any) => Promise<any>>> {
  const python = await pyodide();
  const micropip = await load_micropip(python);
  const route_id = JSON.stringify(id);

  await load_primate_run(python, micropip, primate_run);
  for (const pkg of packages) {
    await load_package(micropip, pkg);
  }

  await python.runPython(`
    from primate import Route
    Route.clear(${route_id})
    Route.scope(${route_id})
  `);

  await python.runPython(source);

  const entries = await get_entries(python, id);
  const wrapped_session = wrap_session(context.session);
  const wrapped_i18n = wrap_i18n(context.i18n);

  return Object.fromEntries(
    entries.map(({ verb, content_type }) => [
      verb.toLowerCase(),
      async (request: any) => {
        const jsReq = await to_request(request, content_type);
        const suffix = crypto.randomUUID().replaceAll("-", "_");
        const bindings = {
          js_req: jsReq,
          helpers_obj: helpers,
          session_obj: wrapped_session,
          i18n_obj: wrapped_i18n,
        };
        const names = Object.keys(bindings).map(key => `${key}_${suffix}`);
        for (const [key, value] of Object.entries(bindings)) {
          python.globals.set(`${key}_${suffix}`, value);
        }

        const verb_str = JSON.stringify(verb);
        try {
          const result = await python.runPythonAsync(`
            from primate import Route
            await Route.call_js(${route_id}, ${verb_str},
              js_req_${suffix}, helpers_obj_${suffix},
              session_obj_${suffix}, i18n_obj_${suffix})
          `);
          return to_response(result);
        } catch (e: any) {
          console.error(`python error (${verb.toLowerCase()})`, e);
          throw e;
        } finally {
          for (const name of names) python.globals.delete(name);
        }
      },
    ]),
  );
}
