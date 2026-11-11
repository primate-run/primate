import type BuildApp from "#build/App";
import io from "@rcompat/io";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import * as esbuild from "esbuild";

// Exclude framework startup, assets, migrations, and view generation. Route
// modules themselves (and their imports) are trusted application code and may
// run top-level initialization in the validator subprocess.
// Keep native-addon resolution: route imports need the same staged bindings
// as the server bundle, even though validation never invokes their handlers.
const unrelated = new Set([
  "primate/server/assets",
  "primate/server/migrations",
  "primate/server/views",
  "primate/server/virtual/templates",
  "primate/server/live-reload",
]);

const core = await runtime.projectRoot(import.meta.dirname);

export default async function validate_routes(
  app: BuildApp,
  options: esbuild.BuildOptions,
  timeout = 30_000,
) {
  const artifact = app.path.build.join(".primate-validate-routes.js")
    .normalize();
  try {
    const result = await esbuild.build({
      ...options,
      // Validation runs on the build host, not the target server. This keeps
      // cross-target builds possible without requiring a target runtime.
      conditions: [
        runtime.name,
        ...app.conditions,
        ...app.config("conditions"),
        "module", "import", "runtime", "default",
      ],
      external: ["node:*", "bun:*", ...app.config("build.external")],
      entryPoints: undefined,
      stdin: {
        // Static imports finish evaluating (including top-level await) before
        // this entry runs. Exit explicitly: a valid route may retain handles.
        contents: 'import "app:routes"; import runtime from "@rcompat/runtime";'
          + " runtime.exit(0);",
        // app:routes and each route supply their own application resolveDir.
        resolveDir: core.path,
        sourcefile: "primate-validate-routes.ts",
      },
      outfile: artifact.path,
      outdir: undefined,
      minify: false,
      sourcemap: "inline",
      treeShaking: false,
      plugins: app.plugins("server").filter(plugin =>
        !unrelated.has(plugin.name)),
      write: false,
    });
    const output = result.outputFiles.find(file =>
      file.path === artifact.path);
    if (is.undefined(output)) throw new Error("Missing route validator output");
    await artifact.write(output.text);

    const args = runtime.name === "deno"
      ? ["run", "--allow-all", artifact.path]
      : runtime.name === "node"
      ? ["--enable-source-maps", artifact.path]
      : [artifact.path];
    const child = io.spawn(runtime.bin, args, {
      cwd: app.root.path,
      timeout,
    });
    const [status, stderr, stdout] = await Promise.all([
      child.status,
      new Response(child.stderr).text(),
      new Response(child.stdout).text(),
    ]);
    if (!status.success) {
      throw new Error(status.timedOut
        ? `Route declaration validation timed out after ${timeout} ms`
        : `Route declaration validation failed:\n${
          stderr.trim().length > 0 ? stderr.trim() : stdout.trim()
        }`);
    }
  } finally {
    if (await artifact.exists()) await artifact.remove();
  }
}
