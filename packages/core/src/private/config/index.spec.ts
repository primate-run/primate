import facade_symbols from "#app/facade-symbols";
import config from "#config/index";
import type DB from "#db/DB";
import errors from "#errors";
import test from "@rcompat/test";
import ParseError from "pema/ParseError";

const Code = errors.Code;

const typecheck = (_: () => void) => {};

test.case("body defaults and configurable finite byte limits", assert => {
  assert(config()[facade_symbols.config].http.body).equals({
    limit: 1_048_576, uploadLimit: 16_777_216,
  });
  const configured = config({ http: { body: { limit: 8, uploadLimit: 16 } } });
  assert(configured[facade_symbols.config].http.body)
    .equals({ limit: 8, uploadLimit: 16 });
  const partial = config({ http: { body: { limit: 8 } } });
  assert(partial[facade_symbols.config].http.body)
    .equals({ limit: 8, uploadLimit: 16_777_216 });
  const invalid = [0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1];
  for (const limit of invalid) {
    assert(() => config({ http: { body: { limit } } })).throws();
    assert(() => config({ http: { body: { uploadLimit: limit } } })).throws();
  }
});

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
  // @ts-expect-error numeric HTTP timeouts were removed in 0.43
  config({ http: { timeout: 30_000 } });
});

typecheck(() => {
  config({
    http: {
      timeout: { headers: 60_000, inactivity: 30_000, request: 300_000 },
    },
  });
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

test.case("HTTP timeout accepts strict millisecond policies", assert => {
  assert(config()[facade_symbols.config].http.timeout).equals(undefined);
  assert(config({ http: { timeout: {} } })[facade_symbols.config].http.timeout)
    .equals({});
  const timeout = {
    headers: 2_147_483_647,
    inactivity: 255_000,
    request: 2_147_483_647,
  };
  assert(config({ http: { timeout } })[facade_symbols.config].http.timeout)
    .equals(timeout);
});

test.case("HTTP timeout rejects invalid values and members", assert => {
  for (const timeout of [null, [], "30000"]) {
    assert(() => config({ http: { timeout } } as never)).throws(ParseError);
  }
  for (const inactivity of [-1, 1.5, 255_001, Infinity, NaN]) {
    assert(() => config({ http: { timeout: { inactivity } } }))
      .throws(ParseError);
  }
  assert(() => config({
    http: { timeout: { request: 2_147_483_648 } },
  })).throws(ParseError);
  assert(() => config({
    http: { timeout: { headers: 2_147_483_648 } },
  })).throws(ParseError);
  assert(() => config({
    http: { timeout: { idle: 1_000 } },
  } as never)).throws(ParseError);
});

test.case("numeric HTTP timeout reports its 0.43 replacement", assert => {
  let error: unknown;
  try {
    config({ http: { timeout: 30_000 } } as never);
  } catch (caught) {
    error = caught;
  }
  assert(ParseError.is(error)).true();
  if (!ParseError.is(error)) return;
  assert(error.message).includes("{ inactivity: 30000 }");
});

test.case("server build externals accept packages", assert => {
  assert(config()[facade_symbols.config].build.external).equals([]);
  assert(config({
    build: {
      external: ["satori", "@resvg/resvg-js"],
    },
  })[facade_symbols.config].build.external)
    .equals(["satori", "@resvg/resvg-js"]);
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
