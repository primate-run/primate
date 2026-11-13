import type { DB as CoreDB } from "@primate/core/db";
import test from "@rcompat/test";
import type { DB } from "primate/db";

const typecheck = (_: () => void) => {};

typecheck(() => {
  const db = null as unknown as DB<{ query(sql: string): Promise<unknown> }>;
  const core: CoreDB<{ query(sql: string): Promise<unknown> }> = db;
  void core.client.query("SELECT 1");
});

test.case("primate/db exports the DB type without runtime values",
  async assert => {
    assert(Object.keys(await import("primate/db"))).equals([]);
  });
