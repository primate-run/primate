import compiler from "#compiler";
import type { Artifacts, Prepared } from "#compiler";
import type { Input } from "#module";
import module from "#module";
import tooling from "#tooling";
import type { BuildApp, Module } from "@primate/core";
import type { FileRef } from "@rcompat/fs";
import is from "@rcompat/is";

function wrapper(
  route_scope: string,
  support: FileRef,
  imports: string,
  generation: string,
) {
  const support_module = support.join(imports).path;
  return `
    import route from "primate/route";
    import bytes from "app:wasm/kotlin.wasm"
      with { type: "bytes" };
    import wasm from "@primate/kotlin/wasm";
    import host from "@primate/kotlin/host";
    import session from "app:config:session";
    import {
      importObject,
      setWasmExports,
    } from ${JSON.stringify(support_module)};
    const imports = { importObject, setWasmExports };
    const kotlin = await wasm(bytes, imports, ${JSON.stringify(generation)});
    const scope = ${JSON.stringify(route_scope)};
    const handlers = host.registry(kotlin, scope).map(metadata => {
      const invoke = request => host.invoke(
        kotlin,
        metadata.method,
        scope,
        request,
        session,
      );
      const handler = metadata.contentType === null
        ? invoke
        : route.with({ contentType: metadata.contentType }, invoke);
      return [metadata.method.toLowerCase(), handler];
    });
    export default route(Object.fromEntries(handlers));
  `;
}

async function copy_artifacts(app: BuildApp, artifacts: Artifacts) {
  const support = app.runpath("kotlin");
  await support.createDirectory();
  for (const file of [artifacts.imports, artifacts.builtins]) {
    await file.copy(support.join(file.name));
  }
  const wasm = app.runpath("wasm", "kotlin.wasm");
  await wasm.directory.createDirectory();
  await artifacts.wasm.copy(wasm);
  return { imports: artifacts.imports.name, support };
}

export default function default_module(input: Input = {}): Module {
  const options = module.schema.parse(input);
  const extension = options.extension ?? module.extension;

  return {
    name: module.name,
    setup({ onBuild }) {
      onBuild(async app => {
        const development = app.mode === "development";
        const customized = !is.undefined(input.artifacts)
          || !is.undefined(input.command);
        const developmentCustomized = customized
          || !is.undefined(input.developmentArtifacts)
          || !is.undefined(input.developmentCommand);
        const useTooling = tooling.selected({
          customized: developmentCustomized,
          development,
          enabled: options.developmentTooling,
          launcher: options.developmentToolingCommand,
        });
        if (development && options.developmentTooling && developmentCustomized
          && is.undefined(options.developmentToolingCommand)) {
          const message = "Kotlin Tooling is unavailable for the configured "
            + "development command; using the command path";
          app.log.system`${message}`;
        }
        const createTooling = () => tooling.create({
          launcher: options.developmentToolingCommand,
          root: app.root.path,
        });
        const refreshingClient = useTooling
          ? tooling.refreshing({
            launcher: options.developmentToolingCommand,
            root: app.root.path,
            task: options.developmentTask,
          }, createTooling)
          : undefined;
        const toolingClient = is.defined(refreshingClient)
          ? tooling.owned(refreshingClient)
          : undefined;
        const compiler_options = {
          ...options,
          artifacts: development
            ? options.developmentArtifacts
              ?? (customized ? options.artifacts : module.development.artifacts)
            : options.artifacts,
          command: development
            ? options.developmentCommand
              ?? (customized ? options.command : module.development.command)
            : options.command,
          extension,
        };
        let current: {
          prepared: Prepared;
          staged: Promise<Awaited<ReturnType<typeof copy_artifacts>>>;
        } | undefined;
        let preparation: {
          build: string;
          prepared: Promise<Prepared>;
        } | undefined;

        function prepare(build: { generation: number; id: string }) {
          const identity = `${build.id}:${build.generation}`;
          if (preparation?.build !== identity) {
            preparation = {
              build: identity,
              prepared: compiler.prepare(app, compiler_options),
            };
          }
          return preparation.prepared;
        }

        async function stage(prepared: Prepared) {
          if (current?.prepared.signature === prepared.signature) {
            return current.staged;
          }
          const previous = current?.staged.catch(() => undefined);
          const staged = (async () => {
            await previous;
            const runner = is.defined(toolingClient)
              ? async () => {
                const result = await toolingClient.compile(
                  options.developmentTask,
                );
                return {
                  stderr: result.code === 0 ? "" : result.output,
                  stdout: result.code === 0 ? result.output : "",
                  success: result.code === 0,
                };
              }
              : undefined;
            const artifacts = await compiler.compile(
              app,
              compiler_options,
              prepared,
              runner,
            );
            return copy_artifacts(app, artifacts);
          })();
          current = { prepared, staged };
          return staged;
        }

        const initial = await compiler.prepare(app, compiler_options);
        if (initial.routes > 0) {
          try {
            await stage(initial);
          } catch {
            // The loader reports the failure and retains its watches.
          }
        }

        app.register(module.name, {
          extensions: [extension],
          async onLoad(route, loader_options) {
            const prepared = await prepare(loader_options.build);
            const watched = {
              watchDirs: prepared.watchDirs,
              watchFiles: prepared.watchFiles,
            };
            let staged: Awaited<ReturnType<typeof copy_artifacts>>;
            try {
              staged = await stage(prepared);
            } catch (error) {
              return {
                errors: [is.error(error) ? error.message : String(error)],
                ...watched,
              };
            }
            const generation = `${loader_options.build.id}:`
              + `${loader_options.build.generation}`;
            return {
              contents: wrapper(compiler.scope(route, app.path.routes),
                staged.support, staged.imports, generation),
              ...watched,
            };
          },
          type: "backend",
        });
      });
    },
  };
}
