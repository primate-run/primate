import p from "#index";
import schema_errors from "#schema-errors";
import test from "#test";

const Code = schema_errors.Code;

const minimums = [
  (limit: number) => p.string.min(limit),
  (limit: number) => p.array(p.string).min(limit),
  (limit: number) => p({ value: p.string.optional() }).min(limit),
  (limit: number) => p.partial({ value: p.string }).min(limit),
];

const maximums = [
  (limit: number) => p.string.max(limit),
  (limit: number) => p.array(p.string).max(limit),
];

const lengths = [
  (from: number, to: number) => p.string.length(from, to),
  (from: number, to: number) => p.array(p.string).length(from, to),
];

test.case("minimum cardinalities share bound validation", assert => {
  for (const minimum of minimums) {
    assert(() => minimum(Infinity)).throws(Code.min_limit_not_finite);
    assert(() => minimum(-Infinity)).throws(Code.min_limit_not_finite);
    assert(() => minimum(NaN)).throws(Code.min_limit_not_finite);
    assert(() => minimum(-1)).throws(Code.min_negative);
    assert(() => minimum(1.5)).throws(Code.min_limit_not_integer);
    minimum(0);
    minimum(1);
  }
});

test.case("maximum cardinalities share bound validation", assert => {
  for (const maximum of maximums) {
    assert(() => maximum(Infinity)).throws(Code.max_limit_not_finite);
    assert(() => maximum(-Infinity)).throws(Code.max_limit_not_finite);
    assert(() => maximum(NaN)).throws(Code.max_limit_not_finite);
    assert(() => maximum(-1)).throws(Code.max_negative);
    assert(() => maximum(1.5)).throws(Code.max_limit_not_integer);
    maximum(0);
    maximum(1);
  }
});

test.case("length cardinalities share bound validation", assert => {
  for (const length of lengths) {
    assert(() => length(Infinity, 1)).throws(Code.length_not_finite);
    assert(() => length(0, -Infinity)).throws(Code.length_not_finite);
    assert(() => length(NaN, 1)).throws(Code.length_not_finite);
    assert(() => length(-1, 1)).throws(Code.length_not_positive);
    assert(() => length(0, -1)).throws(Code.length_not_positive);
    assert(() => length(0.5, 1)).throws(Code.length_not_integer);
    assert(() => length(0, 1.5)).throws(Code.length_not_integer);
    assert(() => length(2, 1)).throws(Code.length_from_exceeds_to);
    length(0, 0);
    length(0, 1);
  }
});

test.case("numeric thresholds are not cardinalities", assert => {
  const number = p.number.min(-1.5).max(1.5);

  assert(number.parse(-1.5)).equals(-1.5);
  assert(number.parse(1.5)).equals(1.5);
});

test.case("cardinality errors describe nonnegative inclusive bounds", assert => {
  const message = (create: () => unknown) => {
    try {
      create();
      return "[did not throw]";
    } catch (error) {
      return (error as Error).message;
    }
  };

  assert(message(() => p.string.min(-1)))
    .equals("min: -1 must be nonnegative");
  assert(message(() => p.string.max(-1)))
    .equals("max: -1 must be nonnegative");
  assert(message(() => p.string.length(0, -1)))
    .equals("length: 0 and -1 must be nonnegative");
  assert(message(() => p.string.length(2, 1)))
    .equals("length: 2 must not exceed 1");
});
