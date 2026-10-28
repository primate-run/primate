import p from "#index";
import type InferStore from "#InferStore";
import test from "#test";
import is from "@rcompat/is";
import type { JSONValue } from "@rcompat/type";

// p.json() — opaque JSONValue
test.case("accepts any json value", assert => {
  assert(p.json().parse({ a: 1, b: [true, "x"] }))
    .equals({ a: 1, b: [true, "x"] });
});

test.case("accepts primitive string", assert => {
  assert(p.json().parse("hello")).equals("hello");
});

test.case("accepts primitive number", assert => {
  assert(p.json().parse(42)).equals(42);
});

test.case("accepts primitive float", assert => {
  assert(p.json().parse(3.14)).equals(3.14);
});

test.case("accepts primitive boolean true", assert => {
  assert(p.json().parse(true)).equals(true);
});

test.case("accepts primitive boolean false", assert => {
  assert(p.json().parse(false)).equals(false);
});

test.case("accepts empty object", assert => {
  assert(p.json().parse({})).equals({});
});

test.case("accepts empty array", assert => {
  assert(p.json().parse([])).equals([]);
});

test.case("accepts nested object", assert => {
  const value = { outer: { inner: { deep: true } } };
  assert(p.json().parse(value)).equals(value);
});

test.case("accepts array at root", assert => {
  const value = [1, "two", false, null];
  assert(p.json().parse(value)).equals(value);
});

test.case("accepts null inside object", assert => {
  assert(p.json().parse({ a: 1, b: null })).equals({ a: 1, b: null });
});

test.case("accepts null inside array", assert => {
  assert(p.json().parse([1, null, "three"])).equals([1, null, "three"]);
});

test.case("drops undefined object values", assert => {
  assert(p.json().parse({ port: undefined, host: "localhost" }))
    .equals({ host: "localhost" });
});

test.case("drops nested undefined object values", assert => {
  assert(p.json().parse({ server: { port: undefined, host: "localhost" } }))
    .equals({ server: { host: "localhost" } });
});

test.case("rejects undefined array values", assert => {
  assert(p.json()).invalid_type([[undefined]]);
});

test.case("rejects top-level and nested sparse arrays", assert => {
  const sparse = Array(1);

  assert(p.json()).invalid_type([sparse]);
  assert(p.json()).invalid_type([{ items: sparse }]);
  assert(p.json()).invalid_type([[{ items: [sparse] }]]);
});

test.case("rejects inherited values in sparse array slots", assert => {
  const sparse = Array(1);
  const prototype = Object.create(Array.prototype) as unknown[];
  prototype[0] = "inherited";
  Object.setPrototypeOf(sparse, prototype);

  assert(p.json()).invalid_type([sparse]);
});

test.case("rejects non-json value (bigint)", assert => {
  assert(p.json()).invalid_type([{ a: 1n }]);
});

test.case("rejects non-json value (Date)", assert => {
  assert(p.json()).invalid_type([{ a: new Date() }]);
});

test.case("rejects non-json value (URL)", assert => {
  assert(p.json()).invalid_type([{ a: new URL("https://example.com") }]);
});

for (const [name, value] of [
  ["NaN", Number.NaN],
  ["positive infinity", Number.POSITIVE_INFINITY],
  ["negative infinity", Number.NEGATIVE_INFINITY],
  ["Map", new Map()],
  ["Set", new Set()],
] as const) {
  test.case(`rejects non-json value (${name})`, assert => {
    assert(p.json()).invalid_type([{ value }]);
  });
}

test.case("rejects class instances", assert => {
  class Value {
    value = 1;
  }

  assert(p.json()).invalid_type([{ value: new Value() }]);
});

test.case("rejects cyclic arrays and objects", assert => {
  const array: unknown[] = [];
  array.push(array);
  const object: Record<string, unknown> = {};
  object.self = object;

  assert(p.json()).invalid_type([array]);
  assert(p.json()).invalid_type([object]);
});

test.case("rejects nested cycles but accepts shared values", assert => {
  const cyclic: Record<string, unknown> = {};
  cyclic.child = { parent: cyclic };
  const shared_object = { value: "shared" };
  const shared_array = ["shared"];

  assert(p.json()).invalid_type([{ cyclic }]);
  assert(p.json().parse({ first: shared_object, second: shared_object }))
    .equals({ first: shared_object, second: shared_object });
  assert(p.json().parse({ first: shared_array, second: shared_array }))
    .equals({ first: shared_array, second: shared_array });
});

test.case("rejects undefined", assert => {
  assert(p.json()).invalid_type([undefined]);
});

test.case("json dictionary accepts and serializes nested JSON", assert => {
  const schema = p.json().dict();
  const value = { user: { tags: ["a", null, { active: true }] } };
  assert(schema.parse(value)).equals(value).type<Record<string, JSONValue>>();
  assert(schema.parse({ server: { port: undefined, host: "localhost" } }))
    .equals({ server: { host: "localhost" } });
  assert(schema.parse({})).equals({});
});

test.case("json dictionary rejects other top-level shapes", assert => {
  assert(p.json().dict()).invalid_type([null, [], "text", 1, true, undefined]);
});

test.case("json dictionary retains plain JSON nested validation", assert => {
  const schema = p.json().dict();
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  const sparse = Array(1);
  for (const value of [Symbol("x"), 1n, new Date(), sparse, cyclic]) {
    assert(schema).invalid_type([{ value }]);
  }
  assert(schema).invalid_type([{ items: [undefined] }]);
  assert(schema).invalid_type([{ value: Number.NaN }]);
});

test.case("json dictionary retains Store types and defaults", assert => {
  const permissions = p.json().dict();
  type Store = InferStore<{ permissions: typeof permissions }>;
  const row: Store = { permissions: { nested: [true, null] } };
  assert(permissions.datatype).equals("json");
  assert(permissions.toJSON())
    .equals({ type: "json", datatype: "json", dictionary: true });
  assert(permissions.default({}).parse(undefined)).equals({});
  assert(permissions.optional().parse(undefined)).undefined();
  assert(permissions.parse(row.permissions)).equals(row.permissions);
  assert(p({ permissions })).invalid_type([{ permissions: [1] }],
    "/permissions");
});

test.case("json dictionary does not change existing inner schemas", assert => {
  const inner = p.json(p.is(is.dict));
  const value = { value: Symbol("x") };
  assert(inner.parse(value)).equals(value);
  assert(p.json().toJSON()).equals({ type: "json", datatype: "json" });
});

// p.json() datatype
test.case("p.json() has datatype json", assert => {
  assert(p.json().datatype).equals("json");
});

test.case("p.json(schema) has datatype json", assert => {
  assert(p.json(p({ x: p.string })).datatype).equals("json");
});

// p.json(ObjectType) — strongly typed object
test.case("json(object schema) validates against inner schema", assert => {
  assert(p.json(p({ cart: p.array(p.string) })).parse({ cart: ["a", "b"] }))
    .equals({ cart: ["a", "b"] })
    .type<{ cart: string[] }>();
});

test.case("p.json(object schema) rejects invalid inner data", assert => {
  assert(p.json(p({ cart: p.array(p.string) })))
    .invalid_type([{ cart: [1, 2] }], "/cart/0");
});

test.case("p.json(object schema) rejects missing required field", assert => {
  assert(p.json(p({ cart: p.array(p.string) }))).invalid_type([{}], "/cart");
});

// p.json(ArrayType) — strongly typed array
test.case("json(array schema) validates array of strings", assert => {
  assert(p.json(p.array(p.string)).parse(["a", "b", "c"]))
    .equals(["a", "b", "c"])
    .type<string[]>();
});

test.case("json(array schema) validates array of objects", assert => {
  const schema = p.json(p.array(p({ title: p.string, views: p.u32 })));
  const value = [{ title: "First", views: 42 }];
  assert(schema.parse(value))
    .equals(value)
    .type<{ title: string; views: number }[]>();
});

test.case("json(array schema) rejects invalid elements", assert => {
  assert(p.json(p.array(p.string))).invalid_type([1, 2, 3]);
});

test.case("json(array schema) accepts empty array", assert => {
  assert(p.json(p.array(p.string)).parse([])).equals([]).type<string[]>();
});

// p.json(string) — typed primitive
test.case("json(p.string) validates string", assert => {
  assert(p.json(p.array(p.string)).parse(["hello"])).equals(["hello"])
    .type<string[]>();
});

test.case("json(p.string) rejects non-string", assert => {
  assert(p.json(p.string)).invalid_type([42]);
});

// p.json(number) — typed primitive
test.case("json(p.number) validates number", assert => {
  assert(p.json(p.number).parse(42)).equals(42).type<number>();
});

// p.json(boolean) — typed primitive
test.case("json(p.boolean) validates boolean", assert => {
  assert(p.json(p.boolean).parse(true)).equals(true).type<boolean>();
});

// optional and default
test.case("p.json().optional() works", assert => {
  const schema = p.json().optional();
  assert(schema.parse(undefined)).equals(undefined);
  assert(schema.parse({ x: 1 })).equals({ x: 1 });
});

test.case("p.json(schema).optional() works", assert => {
  const schema = p.json(p({ x: p.number })).optional();
  assert(schema.parse(undefined)).equals(undefined);
  assert(schema.parse({ x: 1 })).equals({ x: 1 });
  //    .type<{ x: number } | undefined>();
});

test.case("p.json(schema).default() works", assert => {
  const schema = p.json(p({ x: p.number })).default({ x: 0 });
  assert(schema.parse(undefined)).equals({ x: 0 }).type<{ x: number }>();
  assert(schema.parse({ x: 5 })).equals({ x: 5 });
});

test.case("p.json(array schema).default() works", assert => {
  const schema = p.json(p.array(p.string)).default([]);
  assert(schema.parse(undefined)).equals([]).type<string[]>();
});

// nested json schemas
test.case("json(nested object schema) validates deeply", assert => {
  const schema = p.json(p({
    user: p({ name: p.string, age: p.u8 }),
    tags: p.array(p.string),
  }));
  const value = { user: { name: "John", age: 30 }, tags: ["a", "b"] };
  assert(schema.parse(value))
    .equals(value)
    .type<{ user: { name: string; age: number }; tags: string[] }>();
});

// compile-time negative tests
test.case("p.json rejects non-json-safe types at compile time", assert => {
  // @ts-expect-error bigint is not JSONValue
  p.json(p({ count: p.bigint }));
  // @ts-expect-error Date is not JSONValue
  p.json(p({ created: p.date }));
  // @ts-expect-error URL is not JSONValue
  p.json(p({ link: p.url }));
  // @ts-expect-error i64 is not JSONValue
  p.json(p({ big: p.i64 }));
  // @ts-expect-error u128 is not JSONValue
  p.json(p({ huge: p.u128 }));
  assert(true).true();
});
