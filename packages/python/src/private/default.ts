import E from "#errors";
import type { Input } from "#module";
import module from "#module";
import declare_sidecars from "#sidecars";
import type { BuildApp, Module } from "@primate/core";
import server from "@primate/core/server";
import fs from "@rcompat/fs";
import io from "@rcompat/io";
import is from "@rcompat/is";

const PACKAGE = "primate-run";
const [MAJOR, MINOR] = server.TAG.split(".").map(Number);

type PackageSource = string | { data: string; filename: string };

function bytes2base64(bytes: Uint8Array): string {
  const chunk_size = 0x8000;
  let result = "";
  for (let i = 0; i < bytes.length; i += chunk_size) {
    const chunk = bytes.slice(i, i + chunk_size);
    result += String.fromCharCode(...chunk);
  }
  return btoa(result);
}

async function package_source(app: BuildApp, published: string) {
  const directory = app.root.join(".primate/python");
  if (!await directory.exists()) return published;

  const wheel = (await directory.files())
    .find(file => file.name.endsWith(".whl"));
  if (is.undefined(wheel)) return published;

  return {
    data: bytes2base64(await wheel.bytes()),
    filename: wheel.name,
  };
}

async function show_package(app: BuildApp): Promise<string | null> {
  function run(command: string) {
    return io.run(command, { cwd: app.root.path })
      .then(result => result.success ? result.stdout.trim() : "")
      .catch(() => "");
  }

  let out = await run(`pip show ${PACKAGE} 2>/dev/null`);
  if (out.length > 0) return out;

  out = await run(`uv pip show ${PACKAGE} 2>/dev/null`);
  if (out.length > 0) return out;

  out = await run(`python -m pip show ${PACKAGE} 2>/dev/null`);
  if (out.length > 0) return out;

  return null;
}

async function check_version(app: BuildApp) {
  const output = await show_package(app);
  if (is.null(output)) throw E.pkg_not_found();

  const version_match = output.match(/Version:\s*(\d+)\.(\d+)\.(\d+)/);
  if (is.null(version_match)) throw E.pkg_not_found();

  const [major, minor] = version_match.slice(1).map(Number);
  if (major !== MAJOR || minor !== MINOR) throw E.pkg_mismatch(major, minor);

  app.log.info`using ${PACKAGE} package ${major}.${minor}.x`;
}

function wrap(
  source: string,
  id: string,
  packages_str: string,
  primate_run: PackageSource,
) {
  return `
    import route from "primate/route";
    import wrapper from "@primate/python/wrapper";
    import app from "$:app";
    import session from "app:config:session";
    const handlers = await wrapper(
      ${JSON.stringify(source)},
      ${packages_str},
      ${JSON.stringify(primate_run)},
      ${JSON.stringify(id)},
      { i18n: app.i18n, session }
    );
    export default route(handlers);
  `;
}

export default function default_module(input: Input = {}): Module {
  const { extension = module.extension } = module.schema.parse(input);

  return {
    name: module.name,

    setup({ onBuild }) {
      onBuild(async app => {
        await check_version(app);

        await declare_sidecars(app);

        const requirements_txt = app.root.join("requirements.txt");
        let packages: string[] = [];
        if (await requirements_txt.exists()) {
          const requirements = await fs.text(requirements_txt);
          packages = requirements
            .split("\n")
            .filter(line => line.trim().length > 0 && !line.startsWith("#"))
            .map(p => p.trim());
        }
        const packages_str = JSON.stringify(packages);
        const primate_run = await package_source(app,
          `${PACKAGE}~=${server.TAG}.0`);

        app.register(module.name, {
          type: "backend",
          extensions: [extension],
          async onLoad(file) {
            const relative = file.relativeTo(app.path.routes);
            const source = await file.text();

            return wrap(source, relative, packages_str, primate_run);
          },
        });
      });
    },
  };
}
