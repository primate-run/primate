import type { FileRef } from "@rcompat/fs";
import error from "@rcompat/error";
import type { Sidecar } from "@primate/core";

function missing(source: FileRef) {
  return error.template`sidecar source ${source.path} does not exist`;
}

const errors = error.coded({
  missing,
});

export default async function(build: FileRef, sidecars: Sidecar[]) {
  for (const { source, destination } of sidecars) {
    if (!await source.exists()) {
      throw errors.missing(source);
    }
    const file = build.join(destination);
    await file.directory.createDirectory();
    await source.copy(file);
  }
}