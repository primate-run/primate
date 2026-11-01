import type Infer from "#Infer";
import ObjectType from "#ObjectType";
import type ParseOptions from "#ParseOptions";
import PartialType from "#PartialType";
import type StoreSchema from "#StoreSchema";
import E from "#errors";
import next from "#path/next";
import resolve from "#resolve";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

export default class StoreType<S extends StoreSchema> extends ObjectType<S> {
  #pk: string | null;
  #sequences: Set<string>;

  constructor(
    properties: S,
    pk: string | null = null,
    sequences: readonly string[] = [],
  ) {
    super(properties);
    this.#pk = pk;
    this.#sequences = new Set(sequences);
  }

  get name() {
    return "store";
  }

  parse(u: unknown, options: ParseOptions = {}): Infer<this> {
    const x = resolve(u);
    const $options = { ...options };
    if (is.defined(x) && !is.dict(x)) throw E.invalid_type(x, "object", $options);
    const input: Dict = x ?? {};
    const out: Dict = {};
    for (const k in this.properties) {
      const generated = k === this.#pk || this.#sequences.has(k);
      if (generated && !(k in input)) continue;
      const parsed = this.properties[k].parse(input[k], next(k, $options));
      if (is.defined(parsed)) out[k] = parsed;
    }
    return out as never;
  }

  partial() {
    return new PartialType(this.properties as any);
  }
}
