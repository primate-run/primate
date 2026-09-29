import config from "#config/index";
import type DB from "#db/DB";
import { Code } from "#errors";
import test from "@rcompat/test";

const typecheck = (_: () => void) => {};

typecheck(() => {
  config({
    db: {
      migrations: {
        // @ts-expect-error autoapply was removed in 0.42
        autoapply: true,
        db: {} as DB,
        table: "migration",
      },
    },
  });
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
