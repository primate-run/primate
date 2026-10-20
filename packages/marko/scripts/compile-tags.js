import { compileSync } from "@marko/compiler";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const source = new URL("../src/private/tags/", import.meta.url);
const output = new URL("../lib/private/tags/", import.meta.url);
const tags = ["Field", "Form", "Head", "HeadServer"];

await mkdir(output, { recursive: true });

for (const tag of tags) {
  const file = new URL(`${tag}.marko`, source);
  const compiled = compileSync(
    await readFile(file, "utf8"),
    fileURLToPath(file),
    { output: "html" },
  );
  await writeFile(new URL(`${tag}.js`, output), compiled.code);
}
