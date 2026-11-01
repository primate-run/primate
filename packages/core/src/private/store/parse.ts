import E from "#db/errors";
import type PK from "#db/PK";
import type { AllowedFKType } from "#store/ForeignKey";
import ForeignKey from "#store/ForeignKey";
import PrimaryKey from "#store/PrimaryKey";
import relation from "#store/relation";
import type StoreInput from "#store/StoreInput";
import type { Dict } from "@rcompat/type";
import type { DataKey, Storable } from "pema";
import is from "@rcompat/is";

const is_pk = (x: unknown): x is PrimaryKey<any> => x instanceof PrimaryKey;
const is_fk = (x: unknown): x is ForeignKey<any> => x instanceof ForeignKey;

export default function parse(input: StoreInput) {
  let pk: PK = null;
  let generate_pk = true;
  const fks = new Map<string, ForeignKey<AllowedFKType>>();
  const schema: Dict<Storable<DataKey>> = {};
  const sequences: string[] = [];

  for (const [key, value] of Object.entries(input)) {
    if (is_pk(value)) {
      if (!is.null(pk)) throw E.pk_multiple_pks(pk, key);
      pk = key;
      generate_pk = value.generate;
      schema[key] = value.type;
    } else if (is_fk(value)) {
      fks.set(key, value);
      schema[key] = value.type;
    } else if (relation.is(value)) {
      // skip — relations are extracted separately
      continue;
    } else {
      schema[key] = value as Storable<DataKey>;
    }
    if ((schema[key] as Storable & { generated?: string }).generated
      === "sequence") sequences.push(key);
  }

  return { pk, generate_pk, fks, schema, sequences };
}
