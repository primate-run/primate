import parseable from "#parseable";
import is from "@rcompat/is";

export default function resolve(x: unknown): unknown {
  return is.object(x) && parseable in x
    ? (x as any)[parseable]()
    : x;
}
