import type { BuildApp } from "@primate/core";

const files = [
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "pyodide-lock.json",
  "pyodide.mjs",
  "python_stdlib.zip",
];

export default async function(app: BuildApp): Promise<void> {
  const pyodide = app.root.join("node_modules", "pyodide");
  if (!await pyodide.exists()) return;

  for (const file of files) {
    app.sidecar({
      source: pyodide.join(file),
      destination: `node_modules/pyodide/${file}`,
    });
  }
}