import entrypoint_name from "#asset/entrypoint-name";
import type { Dict } from "@rcompat/type";
import type { Metafile } from "esbuild";
import is from "@rcompat/is";

type ClientMetadata = {
  entrypoints: Dict<string>;
  imports: Dict<string[]>;
};

export default function client_metadata(
  outputs: Metafile["outputs"],
  pathname: (output: string) => string,
  hashed = true,
): ClientMetadata {
  const entrypoints: Dict<string> = {};
  const imports: Dict<string[]> = {};

  for (const [output, metadata] of Object.entries(outputs)) {
    const src = pathname(output);
    imports[src] = metadata.imports.flatMap(candidate =>
      candidate.external === true || candidate.kind !== "import-statement"
        ? []
        : [pathname(candidate.path)]);

    if (is.undefined(metadata.entryPoint)) continue;
    const name = entrypoint_name(output, hashed);
    entrypoints[src] = name;
    if (is.defined(metadata.cssBundle)) {
      entrypoints[pathname(metadata.cssBundle)] = name;
    }
  }

  return { entrypoints, imports };
}
