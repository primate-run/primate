import bundle_app from "#bundle/app/index";
import type { FileRef } from "@rcompat/fs";

export default async (root: FileRef, contents: string) => {
  return bundle_app(root, { contents, name: "primate-migration-entry.js" });
};
