import type DateType from "#DateType";
import type DefaultType from "#DefaultType";
import p from "#index";
import test from "#test";
import is from "@rcompat/is";

test.case("fail", assert => {
  assert(p.date).invalid_type(["1"]);
});

test.case("pass", assert => {
  assert(p.date).type<DateType>();

  const d = new Date();
  assert(p.date.parse(d)).equals(d).type<Date>();
});

test.case("loose", assert => {
  const d = new Date(1723718400000);

  assert(p.loose.date.parse(1723718400000)).equals(d);
});

test.case("default", assert => {
  const da = new Date();
  const da1 = new Date();

  [p.date.default(da), p.date.default(() => da)].forEach(d => {
    assert(d).type<DefaultType<DateType, Date>>();
    assert(d.parse(undefined)).equals(da).type<Date>();
    assert(d.parse(da)).equals(da).type<Date>();
    assert(d.parse(da1)).equals(da1).type<Date>();
    assert(d).invalid_type([1]);
  });
});

test.case("now", assert => {
  const schema = p.date.now();
  const first = schema.parse(undefined);
  const second = schema.parse(undefined);

  assert(schema).type<DefaultType<DateType, Date>>();
  assert(first).type<Date>();
  assert(is.date(first)).true();
  assert(is.date(second)).true();
  assert(first === second).false();

  first.setTime(0);
  assert(second.getTime() === 0).false();

  const supplied = new Date(1723718400000);
  assert(schema.parse(supplied)).equals(supplied);
  assert(schema).invalid_type([1723718400000]);

  assert(is.date(p.strict.date.now().parse(undefined))).true();
  assert(p.loose.date.now().parse(1723718400000)).equals(supplied);
});

test.case("toJSON", assert => {
  assert(p.date.toJSON())
    .type<{ type: "date"; datatype: "datetime" }>()
    .equals({ type: "date", datatype: "datetime" })
    ;
});
