import type { FileRef } from "@rcompat/fs";

type Sidecar = {
  source: FileRef;
  destination: string;
};

function portable_relative(destination: string): boolean {
  if (destination.includes("\\")) return false;
  if (destination.length === 0 || destination.startsWith("/")) return false;
  if (destination.includes(":")) return false;
  return destination.split("/").every(
    segment => segment.length > 0 && !segment.startsWith("."));
}

export type { Sidecar };
export default function validate(destination: string) {
  return portable_relative(destination);
}