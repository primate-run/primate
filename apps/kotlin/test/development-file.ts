import type { FileRef } from "@rcompat/fs";

async function available(file: FileRef) {
  if (await file.exists()) {
    throw new Error(`development fixture unexpectedly has ${file.name}`);
  }
}

async function remove(file: FileRef, owned: boolean) {
  if (owned && await file.exists()) await file.remove();
}

const development_file = { available, remove };

export default development_file;
