import create_root from "#create-root";
import init from "#init";
import frontend from "@primate/core/frontend";
import type { FileRef } from "@rcompat/fs";
import esbuild from "esbuild";
import type { ModuleCompileOptions } from "svelte/compiler";
import { compile, compileModule } from "svelte/compiler";

const strip = (code: string) => {
  return esbuild.transformSync(code, {
    loader: "ts",
    format: "esm",
  }).code;
};

function base64(text: string) {
  const bytes = new TextEncoder().encode(text);
  const chunk_size = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk_size) {
    binary += String.fromCharCode(...bytes.slice(i, i + chunk_size));
  }
  return btoa(binary);
}

function with_source_map(
  code: string,
  map: { toString(): string },
  file: FileRef,
) {
  const source_map = { ...JSON.parse(map.toString()), sources: [file.path] };
  return `${code}\n//# sourceMappingURL=data:application/json;base64,${
    base64(JSON.stringify(source_map))}`;
}

const options: ModuleCompileOptions = {
  experimental: { async: true },
};

export default frontend({
  ...init,
  root: {
    create: create_root,
  },
  css: {
    filter: /\.sveltecss$/,
  },
  compile: {
    client: (text: string, file: FileRef) => {
      const accessors = true;
      const { css, js } = file.path.endsWith(".js") || file.path.endsWith(".ts")
        // runes in .svelte.[j|t]s
        ? compileModule(strip(text), {
          filename: file.path,
          generate: "client",
          ...options,
        })
        : compile(text, {
          accessors,
          filename: file.path,
          generate: "client",
          ...options,
        })
        ;
      return { css: css?.code ?? "", js: js.code };
    },
    server: (text: string, file: FileRef) => {
      const { js } = file.path.endsWith(".js") || file.path.endsWith(".ts")
        // runes in .svelte.[j|t]s
        ? compileModule(strip(text), {
          filename: file.path,
          generate: "server",
          ...options,
        })
        : compile(text, {
          filename: file.path,
          generate: "server",
          ...options,
        })
        ;
      return with_source_map(js.code, js.map, file);
    },
  },
});
