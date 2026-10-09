import { s_config } from "#app/Facade";
import config from "#config/index";
import type DB from "#db/DB";
import { Code } from "#errors";
import test from "@rcompat/test";
import ParseError from "pema/ParseError";

const typecheck = (_: () => void) => {};

typecheck(() => {
  config({
    migrations: {
      // @ts-expect-error autoapply was removed in 0.42
      autoapply: true,
      db: {} as DB,
      table: "migration",
    },
  });
});

typecheck(() => {
  config({ http: { timeout: 30_000 } });
});

typecheck(() => {
  const app = config({
    migrations: {
      db: {} as DB<{ revision: string }>,
      table: "migration",
    },
  });
  app.migrate({
    id: "a81f3c20",
    parents: [],
    run(db) {
      const revision: string = db.client.revision;
      void revision;
    },
  });
});

test.case("HTTP timeout accepts portable millisecond values", assert => {
  assert(config()[s_config].http.timeout).equals(undefined);
  assert(config({ http: { timeout: 0 } })[s_config].http.timeout).equals(0);
  assert(config({ http: { timeout: 255_000 } })[s_config].http.timeout)
    .equals(255_000);
});

test.case("HTTP timeout rejects values outside the portable range", assert => {
  for (const timeout of [-1, 1.5, 255_001, Infinity, NaN]) {
    assert(() => config({ http: { timeout } })).throws(ParseError);
  }
});

test.case("server build externals accept packages", assert => {
  assert(config()[s_config].build.external).equals([]);
  assert(config({
    build: {
      external: ["satori", "@resvg/resvg-js"],
    },
  })[s_config].build.external).equals(["satori", "@resvg/resvg-js"]);
});

test.case("server build externals reject duplicates", assert => {
  assert(() => config({
    build: {
      external: ["satori", "satori"],
    },
  })).throws(ParseError);
});

test.case("removed migration autoapply configuration fails", assert => {
  assert(() => config({
    db: {
      migrations: {
        autoapply: true,
        db: {},
        table: "migration",
      },
    },
  } as never)).throws(Code.config_migrations_autoapply_removed);
});
