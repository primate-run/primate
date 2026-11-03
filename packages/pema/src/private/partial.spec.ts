import p from "#index";
import schema_errors from "#schema-errors";
import test from "#test";

const Code = schema_errors.Code;

test.case("parse only validates provided keys", assert => {
  const partial = p.partial({ foo: p.string, n: p.number });
  const out = partial.parse({ foo: "hi" });
  assert(out).equals({ foo: "hi" });
});

test.case("ignores unknown keys (loose Partial semantics)", assert => {
  const partial = p.partial({ foo: p.string });
  const out = partial.parse({ extra: 1, foo: "x" });
  assert(out).equals({ foo: "x" });
});

test.case("default returns widened type", assert => {
  const partial = p.partial({ foo: p.string });
  const d = partial.default({ foo: "x" });
  /*assert(d).type<
    DefaultType<PartialType<{ foo: StringType }>,
      { foo?: string }>>();*/
});

test.case("aggregates and rebases child errors", assert => {
  const partial = p.partial({ foo: p.string, n: p.number });
  assert(partial).parse_issues({ foo: 1, n: "x" }, [
    { type: "invalid_type", path: "/foo" },
    { type: "invalid_type", path: "/n" },
  ]);
});

test.case("wraps non-ParseError child throws with proper path", assert => {
  const boom = {
    name: "boom",
    parse(_x: unknown) {
      throw new Error("kaboom");
    },
  } as any;

  const partial = p.partial({ foo: boom });
  assert(partial).parse_issues({ foo: 42 }, [
    { type: "invalid_type", path: "/foo", message: "kaboom" },
  ]);
});

test.case("rejects non-object input", assert => {
  const partial = p.partial({ foo: p.string });
  assert(partial).invalid_type(["nope"]);
});

test.case("closed partial rejects unknown properties", assert => {
  const partial = p.partial({ name: p.string }).closed();

  assert(partial).unknown_property([{ name: "Ada", typo: true }], "/typo");
});

test.case("partial min requires a supplied valid property", assert => {
  const partial = p.partial({
    name: p.string,
    enabled: p.boolean.default(true),
  }).min(1);

  assert(partial).too_small([{}, { typo: true }, { name: undefined }]);
  assert(partial.parse({ name: "Ada" })).equals({ name: "Ada" });
  assert(partial).invalid_type([{ name: 42 }], "/name");
});

test.case("partial closed and min compose for update schemas", assert => {
  const User = {
    name: p.string,
    enabled: p.boolean,
  };
  const update = p.partial(User).closed().min(1);

  assert(update).too_small([{}]);
  assert(update).unknown_property([{ typo: true }], "/typo");
  assert(update.parse({ enabled: true })).equals({ enabled: true });
  assert(update.infer).type<{ name?: string; enabled?: boolean }>();
});

test.case("partial min counts own enumerable properties only", assert => {
  const partial = p.partial({ toString: p.function }).min(1);
  const inherited = {};

  assert(partial).too_small([inherited]);
});

test.case("partial min validates its bound", assert => {
  const partial = p.partial({ name: p.string });

  assert(() => partial.min(-1)).throws(Code.min_negative);
  assert(() => partial.min(Infinity)).throws(Code.min_limit_not_finite);
  assert(() => partial.min(1.5)).throws(Code.min_limit_not_integer);
});

test.case("partial derive and default preserve object policies", assert => {
  const partial = p.partial({ name: p.string }).closed().min(1);
  const derived = partial.derive(update => update.name);
  const fallback = partial.default({ name: "Ada" });

  assert(derived).too_small([{}]);
  assert(derived).unknown_property([{ typo: true }], "/typo");
  assert(fallback.parse(undefined)).equals({ name: "Ada" });
  assert(fallback).unknown_property([{ typo: true }], "/typo");
});
