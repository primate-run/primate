import defer, { is_deferred } from "#response/defer";
import page from "#response/page";
import is from "@rcompat/is";
import test from "@rcompat/test";

test.case("marks an ordinary promise as deferred", async assert => {
  const source = Object.freeze(Promise.resolve(42));
  const value = defer(source);

  assert(is.promise(value)).true();
  assert(is_deferred(value)).true();
  assert(await value).equals(42);
  assert(is_deferred(Promise.resolve(42))).false();
  assert(value).type<number | Promise<number>>();
});

test.case("page props expose deferred values or promises", assert => {
  const _response = page({ later: defer(Promise.resolve(42)) });
  type Props = NonNullable<typeof _response["_props"]>;

  assert({} as Props["later"]).type<number | Promise<number>>();
});
