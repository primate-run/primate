import test from "#test";
import p from "pema";

const parseable = {
  [p.parseable]() {
    return { name: "John", age: 30 };
  },
};

test.case("resolve: object with p.parseable is unwrapped", assert => {
  const schema = p.object({ name: p.string, age: p.number });
  assert(schema.parse(parseable)).equals({ name: "John", age: 30 });
});

test.case("resolve: primitive schema sees unwrapped value", assert => {
  const str_bag = { [p.parseable]() { return "hello"; } };
  assert(p.string.parse(str_bag)).equals("hello");
});

test.case("resolve: legacy global parse symbol is not recognized", assert => {
  const legacy = {
    [Symbol.for("std:symbol/parse")]() {
      return "legacy";
    },
  };

  assert(p.string).invalid_type([legacy]);
});

test.case("resolve: plain value passes through unchanged", assert => {
  assert(p.string.parse("hello")).equals("hello");
  assert(p.number.parse(42)).equals(42);
});
