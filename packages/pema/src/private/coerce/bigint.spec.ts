import p from "#index";
import test from "#test";

const signed = ["bigint", "i64", "i128"] as const;
const unsigned = ["biguint", "u64", "u128"] as const;
const names = [...signed, ...unsigned];

test.case("loose bigint strings preserve integers above 2^53", assert => {
  for (const name of names) {
    assert(p.loose[name].parse("9007199254740993"))
      .equals(9007199254740993n);
  }
  for (const name of signed) {
    assert(p.loose[name].parse("-9007199254740993"))
      .equals(-9007199254740993n);
  }
});

test.case("loose bigint strings preserve fixed-width boundaries", assert => {
  for (const name of names) {
    const width = name.endsWith("128") ? 128n : 64n;
    const is_signed = signed.some(candidate => candidate === name);
    const min = is_signed ? -(2n ** (width - 1n)) : 0n;
    const max = 2n ** (is_signed ? width - 1n : width) - 1n;
    const schema = p.loose[name];
    for (const value of [min, min + 1n, max - 1n, max]) {
      assert(schema.parse(String(value))).equals(value);
      assert(schema.parse(`${value}.0`)).equals(value);
      assert(schema.parse(`${value}e0`)).equals(value);
    }
    assert(schema).out_of_range([String(min - 1n), String(max + 1n)]);
  }
});

test.case("decimal and exponent strings are coerced exactly", assert => {
  const cases: [string, bigint][] = [
    ["9007199254740993.0", 9007199254740993n],
    ["9.007199254740993e15", 9007199254740993n],
    ["900719925474099300e-2", 9007199254740993n],
    ["  +00042.00  ", 42n],
    ["42.", 42n],
    ["4.2e1", 42n],
    [".42E+2", 42n],
    ["0004200e-2", 42n],
    ["0.00042e5", 42n],
    ["0e999999999999999999999", 0n],
    ["-0e-999999999999999999999", 0n],
    [".0", 0n],
    ["\t-0.000\n", 0n],
  ];
  for (const name of names) {
    for (const [input, expected] of cases) {
      assert(p.loose[name].parse(input)).equals(expected);
    }
  }
  for (const name of signed) {
    assert(p.loose[name].parse(" -9.007199254740993e15 "))
      .equals(-9007199254740993n);
  }
});

test.case("fractional strings never become rounded bigint integers", assert => {
  for (const name of names) {
    assert(p.loose[name]).invalid_type([
      "1.0000000000000001", "9007199254740993.1",
      "90071992547409931e-1", "1e-999999999999999999999",
      "1e-324", "0.1", ".1", "1.01e1",
      "-1.0000000000000001", "-1e-324",
    ]);
  }
});

test.case("invalid bigint strings retain ParseError handling", assert => {
  for (const name of names) {
    assert(p.loose[name]).invalid_type([
      "", " ", "0x10", "0b10", "0o10", "+0x10", "1_000", "1n",
      "Infinity", "NaN", "1e309", "1e999999999999999999999",
      "1e", ".", "+", "--1", "1 2", "１２",
    ]);
    assert(p.loose[name]).invalid_type([
      true, false, null, undefined, 1.1, Infinity, NaN,
    ]);
  }
});

test.case("strict bigint schemas and number inputs are unchanged", assert => {
  for (const name of names) {
    assert(p[name]).invalid_type(["42", "42.0", "4.2e1", 42]);
    assert(p.strict[name]).invalid_type(["42", "42.0", "4.2e1", 42]);
    assert(p[name].parse(42n)).equals(42n);
    assert(p.loose[name].parse(42n)).equals(42n);
    assert(p.loose[name].parse(42)).equals(42n);
    assert(p.loose[name].parse(Number("9007199254740993")))
      .equals(9007199254740992n);
  }
  for (const name of unsigned) {
    assert(p.loose[name]).out_of_range(["-1", -1, -1n]);
  }
});

test.case("bigint coercion preserves issue paths and custom validators",
  assert => {
    assert(p({ value: p.loose.u64 })).parse_issues({
      value: "18446744073709551616",
    }, [{ type: "out_of_range", path: "/value" }]);
    assert(p({ value: p.loose.bigint })).parse_issues({
      value: "1.0000000000000001",
    }, [{ type: "invalid_type", path: "/value" }]);
    const custom = p.loose.bigint.check(() => false, "custom bigint message");
    assert(custom).parse_issues("9007199254740993", [{
      type: "invalid_format", message: "custom bigint message",
    }]);
  });
