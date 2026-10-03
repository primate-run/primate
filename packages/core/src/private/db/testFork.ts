import type DB from "#db/DB";
import type { ForkOptions } from "#db/DB";
import test from "@rcompat/test";
import is from "@rcompat/is";

/** Shared ownership contract for independently closable database instances. */
export default <D extends DB>(db: D & { fork(options?: ForkOptions): D }) => {
  test.case("fork inherits database and closes independently", async assert => {
    const table = "primate_fork_contract";
    const fork = db.fork();
    let closed = false;

    try {
      await fork.schema.delete(table);
      await fork.schema.create(table, { name: "id", generate: false }, {
        id: "string",
      });
      assert(is.null(await db.schema.introspect(table, "id"))).false();

      await fork.close();
      closed = true;
      assert(is.null(await db.schema.introspect(table, "id"))).false();
    } finally {
      await db.schema.delete(table);
      if (!closed) await fork.close();
    }
  });
};
