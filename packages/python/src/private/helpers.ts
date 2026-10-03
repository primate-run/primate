import is from "@rcompat/is";
function integer(n: number) {
  return is.int(n);
}

export default {
  type(value: unknown) {
    if (is.number(value)) return integer(value) ? "integer" : "float";
    if (is.boolean(value)) return "boolean";
    if (is.string(value)) return "string";
    if (is.array(value)) return "array";
    if (is.null(value)) return "nil";
    if (is.object(value)) return "object";

    return undefined;
  },
};
