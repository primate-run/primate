import E from "#errors";
import type { Input } from "#module";
import module from "#module";
import type { BuildApp, Module } from "@primate/core";
import server from "@primate/core/server";
import env from "@rcompat/env";
import type { FileRef } from "@rcompat/fs";
import http from "@rcompat/http";
import io from "@rcompat/io";
import type { RunOptions } from "@rcompat/io";
import is from "@rcompat/is";

const GEM = "primate-run";
const [MAJOR, MINOR] = server.TAG.split(".").map(Number);

function detect_routes(code: string): string[] {
  const found: string[] = [];
  for (const method of http.methods) {
    const rx = new RegExp(
      `\\bRoute\\.${method.toLowerCase()}\\s*(\\([^)]*\\)\\s*)?do\\b`,
    );
    if (rx.test(code)) found.push(method);
  }
  return found;
}

async function gem_version(
  root: FileRef,
  environment: NonNullable<RunOptions["env"]> = env.toJSON(),
): Promise<string | void> {
  const gemfile = root.join("Gemfile").path;
  const cmd =
    "bundle exec ruby -e 'begin; "
    + `puts Gem::Specification.find_by_name("${GEM}").version; `
    + "rescue Gem::LoadError; exit 2; end'";
  try {
    const result = await io.run(cmd, {
      env: { ...environment, BUNDLE_GEMFILE: gemfile },
    });
    if (!result.success) return;
    const out = result.stdout.trim();
    if (out !== "") return out;
  } catch {
    return;
  }
}

async function check_version(app: BuildApp) {
  const version = await default_module.gem_version(app.root);
  // eslint-disable-next-line no-restricted-syntax -- narrow string | void
  if (version === undefined) throw E.pkg_not_found();
  const version_match = version.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (is.null(version_match)) throw E.gem_not_found();
  const [, major, minor] = version_match.map(Number);
  if (major !== MAJOR || minor !== MINOR) throw E.pkg_mismatch(major, minor);
  app.log.info`using ${GEM} gem ${major}.${minor}.x`;
}

function wrap(source: string, id: string, root: FileRef) {
  return `
    import route from "primate/route";
    import wrapper from "@primate/ruby/wrapper";
    import app from "$:app";
    import session from "app:config:session";
    const handlers = await wrapper(
      ${JSON.stringify(source)}, ${JSON.stringify(id)}, {
      i18n: app.i18n, session,
    }, ${JSON.stringify(root.path)});
    export default route(handlers);
  `;
}

function default_module(input: Input = {}): Module {
  const { extension = module.extension } = module.schema.parse(input);

  return {
    name: module.name,

    setup({ onBuild }) {
      onBuild(async app => {
        await check_version(app);

        app.register(module.name, {
          type: "backend",
          extensions: [extension],
          async onLoad(file) {
            const source = await file.text();
            const routes = detect_routes(source);
            if (routes.length === 0) throw E.no_routes_detected(file);
            app.log.info`found routes in ${file}: ${routes.join(", ")}`;

            const id = file.relativeTo(app.path.routes)
              .replace(/\.rb$/, "");

            return wrap(source, id, app.root);
          },
        });
      });
    },
  };
}

default_module.gem_version = gem_version;

export default default_module;
