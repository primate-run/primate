import declaration from "#db/migration/declaration";
import test from "@rcompat/test";

test.case("validates migration declarations", assert => {
  const run = () => undefined;
  assert(declaration.parse({
    id: "a81f3c20",
    parents: ["23f24df1"],
    run,
  })).equals({
    id: "a81f3c20",
    parents: ["23f24df1"],
    run,
  });
});

test.case("generates random revision IDs outside the used set", assert => {
  const first = declaration.generate_id();
  const second = declaration.generate_id(new Set([first]));
  assert(declaration.ID.test(first)).true();
  assert(declaration.ID.test(second)).true();
  assert(second === first).false();
});

test.case("rejects malformed migration declarations", assert => {
  assert(() => declaration.parse(null as never)).throws(Error);
  assert(() => declaration.parse({ id: "A81F3C20", parents: [] }))
    .throws(Error);
  assert(() => declaration.parse({
    id: "a81f3c20",
    parents: ["23f24df1", "23f24df1"],
  })).throws(Error);
});
