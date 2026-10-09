import type DB from "#db/DB";
import E from "#db/errors";
import is from "@rcompat/is";
import type { MaybePromise } from "@rcompat/type";

const ID = /^[0-9a-f]{8}$/;

function generate_id(used: ReadonlySet<string> = new Set()) {
  let id: string;
  do id = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
  while (used.has(id));
  return id;
}

export type MigrationDeclaration<D extends DB = DB> = {
  id: string;
  parents: readonly string[];
  run?: (db: D) => MaybePromise<unknown>;
};

export type MigrationEntry<D extends DB = DB> = MigrationDeclaration<D> & {
  name: string;
};

function parse<D extends DB>(
  value: MigrationDeclaration<D>,
): MigrationDeclaration<D> {
  if (!is.dict(value)) throw E.migration_declaration_invalid();
  if (!is.string(value.id) || !ID.test(value.id)) {
    throw E.migration_id_invalid(value.id);
  }
  if (!is.array(value.parents)) throw E.migration_parents_invalid(value.id);

  const parents = [...value.parents];
  for (const parent of parents) {
    if (!is.string(parent) || !ID.test(parent)) {
      throw E.migration_parent_invalid(value.id, parent);
    }
  }
  if (new Set(parents).size !== parents.length) {
    throw E.migration_parent_duplicate(value.id);
  }
  if (is.defined(value.run) && !is.function(value.run)) {
    throw E.migration_run_invalid(value.id);
  }

  return is.defined(value.run)
    ? { id: value.id, parents, run: value.run }
    : { id: value.id, parents };
}

const declaration = { ID, generate_id, parse };

export default declaration;
