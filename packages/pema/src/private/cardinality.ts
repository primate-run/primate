import S from "#schema-errors";
import is from "@rcompat/is";

function min(limit: number) {
  if (!is.finite(limit)) throw S.min_limit_not_finite(limit);
  if (limit < 0) throw S.min_negative(limit);
  if (!is.int(limit)) throw S.min_limit_not_integer(limit);
}

function max(limit: number) {
  if (!is.finite(limit)) throw S.max_limit_not_finite(limit);
  if (limit < 0) throw S.max_negative(limit);
  if (!is.int(limit)) throw S.max_limit_not_integer(limit);
}

function length(from: number, to: number) {
  if (!is.finite(from) || !is.finite(to)) {
    throw S.length_not_finite(from, to);
  }
  if (from < 0 || to < 0) throw S.length_not_positive(from, to);
  if (!is.int(from) || !is.int(to)) throw S.length_not_integer(from, to);
  if (from > to) throw S.length_from_exceeds_to(from, to);
}

const cardinality = { length, max, min };

export default cardinality;
