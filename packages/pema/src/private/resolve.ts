import parse_symbol from "#parse-symbol";
import is from "@rcompat/is";

export default function resolve(x: unknown): unknown {
  return is.object(x) && parse_symbol in x
    ? (x as any)[parse_symbol]()
    : x;
}
