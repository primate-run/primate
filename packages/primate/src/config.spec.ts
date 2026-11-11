import core from "@primate/core";
import app from "primate/app";
import type { AppFacade } from "primate/app";
import type LegacyFacade from "primate/AppFacade";
import legacy from "primate/config";
import test from "@rcompat/test";
import sqlite from "@primate/sqlite";
import p from "pema";

const typecheck = (_: () => void) => {};

typecheck(() => {
  const defaults: AppFacade = app();
  const compatible: LegacyFacade = defaults;
  void compatible;

  const configured = app({
    client: { partitions: { public: "/" }, routes: { "/": "public" } },
    env: { schema: p({ PORT: p.uint }) },
    i18n: {
      defaultLocale: "en",
      locales: { en: { welcome: "Welcome" }, de: { welcome: "Hallo" } },
    },
    migrations: { table: "migrations", db: sqlite() },
  });
  const exact: AppFacade<
    { PORT: typeof p.uint },
    { defaultLocale: "en"; locales: {
      en: { welcome: string }; de: { welcome: string };
    }; },
    ReturnType<typeof sqlite>
  > = configured;
  const port: number = configured.env("PORT");
  const locale: "en" | "de" = configured.i18n.locale.get();
  const translated: string = configured.i18n("welcome");
  configured.migrate({ id: "a81f3c20", parents: [], run(db) {
    const selected: ReturnType<typeof sqlite> = db;
    void selected;
  } });
  // @ts-expect-error unknown environment key
  configured.env("MISSING");
  // @ts-expect-error unknown locale
  configured.i18n.locale.set("fr");
  // @ts-expect-error unknown message key
  configured.i18n("missing");
  app({ client: { partitions: { public: "/" }, routes: {
    // @ts-expect-error routes must reference a declared partition
    "/": "private",
  } } });
  void exact;
  void port;
  void locale;
  void translated;
});

test.case("primate/app exports only the factory at runtime", async assert => {
  assert(Object.keys(await import("primate/app"))).equals(["default"]);
});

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
