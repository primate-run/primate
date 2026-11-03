import read from "#client/deferred";
import type Data from "#client/Data";
import defer from "#response/defer";
import deferred from "#response/deferred";
import test from "@rcompat/test";
import is from "@rcompat/is";

function pending<T>() {
  let reject!: (error: unknown) => void;
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, reject, resolve };
}

const data = (props: Record<string, unknown>): Data => ({
  assets: [],
  csr: true,
  frontend: "test",
  mode: "production",
  modules: {},
  partition: "default",
  props,
  request: {} as never,
  ssr: true,
  view: "page",
});

test.case("leaves ordinary views unchanged", async assert => {
  const view = { name: "page", props: { immediate: 1 }, view: () => "" };

  assert((await deferred.resolve_views([view]))[0] === view).true();
  assert(deferred.split_views([view]).views[0] === view).true();
});

test.case("resolves deferred props before SSR", async assert => {
  const views = await deferred.resolve_views([{
    name: "page",
    props: { immediate: 1, later: defer(Promise.resolve(2)) },
    view: () => "",
  }]);

  assert(views[0]!.props).equals({ immediate: 1, later: 2 });
});

test.case("streams deferred props after the initial view", async assert => {
  const later = pending<number>();
  const prepared = deferred.split_views([{
    name: "page",
    props: { immediate: 1, later: defer(later.promise) },
    view: () => "",
  }]);
  const response = deferred.stream(
    data(prepared.views[0]!.props),
    prepared.pending,
    {},
  );

  const page = await read(response);
  const value = (page.props as Record<string, unknown>)
    .later as Promise<number>;
  assert(is.promise(value)).true();
  later.resolve(2);
  assert(await value).equals(2);
});

test.case("late failure rejects its deferred prop", async assert => {
  const later = pending<number>();
  const prepared = deferred.split_views([{
    name: "page",
    props: { later: defer(later.promise) },
    view: () => "",
  }]);
  const page = await read(deferred.stream(
    data(prepared.views[0]!.props),
    prepared.pending,
    {},
  ));
  const value = (page.props as Record<string, unknown>)
    .later as Promise<number>;

  later.reject(new TypeError("could not load"));
  try {
    await value;
    assert().fail("deferred prop should reject");
  } catch (error) {
    assert((error as Error).name).equals("TypeError");
    assert((error as Error).message).equals("could not load");
  }
});
