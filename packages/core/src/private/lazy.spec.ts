import lazy from "#lazy";
import test from "@rcompat/test";

test.case("initializes once on first access", assert => {
  let calls = 0;
  const object = {};
  const get = lazy(() => {
    calls++;
    return object;
  });

  assert(calls).equals(0);
  assert(get()).equals(object);
  assert(get()).equals(object);
  assert(calls).equals(1);
});

test.case("caches an undefined result", assert => {
  let calls = 0;
  const get = lazy(() => {
    calls++;
    return undefined;
  });

  assert(get()).undefined();
  assert(get()).undefined();
  assert(calls).equals(1);
});

test.case("retries after initialization throws", assert => {
  let calls = 0;
  const get = lazy(() => {
    calls++;
    if (calls === 1) throw new Error("first attempt");
    return "ready";
  });

  assert(get).throws("first attempt");
  assert(get()).equals("ready");
  assert(get()).equals("ready");
  assert(calls).equals(2);
});
