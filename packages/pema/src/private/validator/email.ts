import type MessageOptions from "#validator/MessageOptions";
import regex from "#validator/regex";

// Choose the first dot after the domain's first character. Keeping dots out
// of the preceding repetition avoids quadratic backtracking on hostile input.
const re = /^[^\s@]+@[^\s@][^\s@.]*\.[^\s@]+$/u;

export default function email(options?: MessageOptions<string>) {
  return regex(re, options ?? (x => `"${x}" is not a valid email`));
}
