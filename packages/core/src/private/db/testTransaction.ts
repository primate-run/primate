import type DB from "#db/DB";
import type { TransactionalDB } from "#db/DB";
import db_errors from "#db/errors";
import store from "#store";
import key from "#store/key";
import errors from "@rcompat/error";
import test from "@rcompat/test";
import p from "pema";

type Database = DB & TransactionalDB;
type Fixture = {
  first: Database;
  second: Database;
  cleanup?(): void | Promise<void>;
};

async function code(operation: () => unknown) {
  try {
    await operation();
  } catch (error) {
    if (errors.CodeError.is(error)) return error.code;
    throw error;
  }
}

/** Registers the common public transaction contract for a SQL driver. */
export default function test_transaction(create: () => Fixture) {
  test.case("conforms to the scoped SQL Store transaction contract",
    async assert => {
      const fixture = create();
      const { first, second } = fixture;
      const table = `transaction_${crypto.randomUUID().replaceAll("-", "")}`;
      const detail_table = `${table}_detail`;
      const schema = {
        id: key.primary(p.string, { generate: false }),
        position: p.u32.sequence(),
        value: p.string,
        details: store.relation.many({
          table: detail_table,
          by: "item_id",
        }),
      };
      const detail_schema = {
        id: key.primary(p.string, { generate: false }),
        item_id: key.foreign(p.string),
        note: p.string,
      };
      const First = store({ table, db: first, schema });
      const Second = store({ table, db: second, schema });
      const Details = store({
        table: detail_table,
        db: first,
        schema: detail_schema,
      });

      try {
        await First.create();
        await Details.create();
        assert(await code(() => First.lock("missing")))
          .equals(db_errors.Code.transaction_required);

        {
          await using _tx = await first.transaction();
          assert(await code(() => First.lock("missing")))
            .equals(db_errors.Code.record_not_found);
          const inserted = await First.insert([
            { id: "first", value: "one" },
            { id: "second", value: "two" },
          ]);
          assert(inserted.map(record => record.position)).equals([1, 2]);
          assert(await First.count()).equals(2);
          assert(await Second.count()).equals(0);
        }
        assert(await Second.count()).equals(0);

        {
          await using tx = await first.transaction();
          await First.insert({ id: "committed", value: "three" });
          await Details.insert({
            id: "detail",
            item_id: "committed",
            note: "related",
          });
          const locked = await First.lock("committed", {
            select: ["value"],
            with: {
              details: { store: Details, select: ["note"] },
            },
          });
          assert(locked).equals({
            value: "three",
            details: [{ note: "related" }],
          });
          await tx.commit();
        }
        assert((await Second.get("committed")).value).equals("three");
      } finally {
        await first.schema.delete(detail_table);
        await first.schema.delete(table);
        await Promise.all([first.close(), second.close()]);
        await fixture.cleanup?.();
      }
    });
}
