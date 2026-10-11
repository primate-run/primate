import E from "#errors";
import type Validator from "#Validator";
import message from "#validator/message";
import type MessageOptions from "#validator/MessageOptions";
import is from "@rcompat/is";

type Input = string | unknown[];

export default function length<I extends Input>(
  from: number,
  to: number,
  options?: MessageOptions<I>): Validator<I> {
  const format = message(options, () => "length out of range");

  return (x: I) => {
    if (!is.string(x) && !is.array(x)) {
      throw E.invalid_type(x, "string or array");
    }

    if (x.length < from || x.length > to) throw E.out_of_range(x, format(x));
  };
};
