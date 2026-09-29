import type MessageOptions from "#validator/MessageOptions";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

export default function message<T>(
  options: MessageOptions<T> | undefined,
  fallback: (value: T) => string) {
  const option = is.dict(options) ? (options as Dict).message : options;

  return (value: T) => typeof option === "function"
    ? option(value)
    : option ?? fallback(value);
}
