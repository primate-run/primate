import core from "@primate/core";
import app from "primate/app";
import legacy from "primate/config";
import test from "@rcompat/test";

test.case("app and legacy config factories are equivalent", assert => {
  const log = core.logger.scope(() => {
    const scoped = core.logger();
    const supported = app({ http: { port: 8080 } });
    const deprecated = legacy({ http: { port: 8080 } });
    legacy({ http: { port: 8081 } });

    assert(supported.config("http.port")).equals(8080);
    assert(deprecated.config("http.port")).equals(8080);
    return scoped;
  });

  assert(log.deprecations.map(entry => entry.message)).equals([
    "primate/config is deprecated; use primate/app instead",
    "primate/config is deprecated; use primate/app instead",
  ]);
});

test.case("legacy config preserves validation failures", assert => {
  const message = ".http.timeout: expected an object in 0.43; replace the "
    + "number with { inactivity: 10 }";
  assert(() => app({ http: { timeout: 10 } } as never)).throws(message);
  assert(() => legacy({ http: { timeout: 10 } } as never))
    .throws(message);
});
