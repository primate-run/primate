import type { FileRef } from "@rcompat/fs";
import esbuild from "esbuild";

type Source = FileRef | { contents: string; name: string };

export default async function bundle_app(root: FileRef, source: Source) {
  const output = root.join(`.primate-app-${crypto.randomUUID()}.js`);
  const tsconfig = root.join("tsconfig.json");
  try {
    const result = await esbuild.build({
      absWorkingDir: root.path,
      ..."contents" in source
        ? { stdin: {
          contents: source.contents,
          resolveDir: root.path,
          sourcefile: source.name,
          loader: "js",
        } }
        : { entryPoints: [source.path] },
      outfile: output.path,
      bundle: true,
      format: "esm",
      packages: "external",
      platform: "node",
      ...await tsconfig.exists() ? { tsconfig: tsconfig.path } : {},
      sourcemap: "inline",
      logLevel: "silent",
      write: false,
    });
    await output.write(result.outputFiles[0].text);
    return await output.import("default");
  } finally {
    if (await output.exists()) await output.remove();
  }
}
