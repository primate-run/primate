import type { LogEntry } from "#logger";
import logger from "#logger";
import parse from "#request/parse";
import test from "@rcompat/test";

test.case("request context exposes five isolated operations", assert => {
  const first = parse(new Request("https://example.test/first"));
  const second = parse(new Request("https://example.test/second"));
  const context = first.context;

  assert(context.has("count")).false();
  assert(context.try<number>("count")).undefined();
  assert(context.set("count", 1)).equals(context);
  assert(context.set<number>("count", previous => (previous ?? 0) + 1))
    .equals(context);
  assert(context.has("count")).true();
  assert(context.try<number>("count")).equals(2);
  assert(context.get<number>("count")).equals(2);
  assert(second.context.has("count")).false();
  assert(context.delete("count")).equals(context);
  assert(context.has("count")).false();
  assert(() => context.get("count")).throws("Missing context key: count");
});

test.case("legacy context aliases warn on every call", assert => {
  const entries: LogEntry[] = [];
  const request = parse(
    new Request("https://example.test"),
    logger("error", [entry => entries.push(entry)]),
  );

  assert(request.set("value", 1)).equals(request);
  assert(request.has("value")).true();
  assert(request.has("value")).true();
  assert(request.try<number>("value")).equals(1);
  assert(request.get<number>("value")).equals(1);
  assert(request.delete("value")).equals(request);

  assert(entries.map(entry => entry.message)).equals([
    "request.set() is deprecated; use request.context.set() instead",
    "request.has() is deprecated; use request.context.has() instead",
    "request.has() is deprecated; use request.context.has() instead",
    "request.try() is deprecated; use request.context.try() instead",
    "request.get() is deprecated; use request.context.get() instead",
    "request.delete() is deprecated; use request.context.delete() instead",
  ]);
});

test.case("legacy context calls during a build are diagnostics",
  async assert => {
    const log = await logger.scope(async () => {
      const scoped = logger("error");
      const request = parse(new Request("https://example.test"), scoped);
      await Promise.resolve();
      request.has("value");
      return scoped;
    });

    assert(log.deprecations.map(entry => entry.message)).equals([
      "request.has() is deprecated; use request.context.has() instead",
    ]);
  });
