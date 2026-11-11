import type { FileRef } from "@rcompat/fs";

export default (file: FileRef) => file.extension === ".kt"
  ? "routes/Index.kt"
  : `routes/index${file.fullExtension}`;
