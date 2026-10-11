import E from "#errors";
import GenericType from "#GenericType";
import type Infer from "#Infer";
import type InferInputSchema from "#InferInputSchema";
import Loose from "#Loose";
import type Mode from "#Mode";
import OptionalType from "#OptionalType";
import type ObjectPolicy from "#ObjectPolicy";
import type Parsed from "#Parsed";
import ParsedKey from "#ParsedKey";
import type ParseOptions from "#ParseOptions";
import next from "#path/next";
import resolve from "#resolve";
import SE from "#schema-errors";
import type Serialized from "#Serialized";
import type OptionalTrait from "#trait/Optional";
import is from "@rcompat/is";
import type { Dict, Newable, Unpack } from "@rcompat/type";

type ObjectInfer<P extends Dict<Parsed<unknown>>> = {
  [K in keyof P]: P[K]["infer"];
};

export default class ObjectType<
  P extends Dict<Parsed<unknown>> = Dict<Parsed<unknown>>,
  M extends Mode = undefined,
  I = ObjectInfer<P>,
> extends GenericType<P, I, "ObjectType">
  implements OptionalTrait {
  #properties: P;
  #options: ParseOptions;
  #policy: ObjectPolicy;
  [Loose]: M;

  declare readonly Complement: ObjectType<Record<
    Exclude<string, keyof P>, Parsed<unknown>>>;

  constructor(
    properties: P,
    mode?: M,
    options: ParseOptions = {},
    policy: ObjectPolicy = {},
  ) {
    super();
    this.#properties = properties;
    this[Loose] = mode as M;
    this.#options = options;
    this.#policy = policy;
  }

  get name() {
    const props = Object.entries(this.#properties)
      .map(([k, v]) => `${k}: ${v.name}`)
      .join(", ");
    return `{ ${props} }`;
  }

  get properties() {
    return this.#properties;
  }

  get input() {
    return undefined as InferInputSchema<P>;
  }

  #derive(options: ParseOptions): this {
    const Constructor = this.constructor as Newable<this>;
    const instance = new Constructor(
      this.#properties,
      this[Loose],
      { ...this.#options, ...options },
      this.#policy,
    );
    instance[Loose] = this[Loose];
    return instance;
  }

  optional() {
    return new OptionalType(this);
  }

  closed() {
    return new ObjectType<P, M, I>(
      this.#properties,
      this[Loose],
      this.#options,
      { ...this.#policy, closed: true },
    );
  }

  min(limit: number) {
    if (!is.finite(limit)) throw SE.min_limit_not_finite(limit);
    if (limit < 0) throw SE.min_negative(limit);
    if (!is.int(limit)) throw SE.min_limit_not_integer(limit);
    return new ObjectType<P, M, I>(
      this.#properties,
      this[Loose],
      this.#options,
      { ...this.#policy, minimum: limit },
    );
  }

  shape<T>() {
    return new ObjectType<P, M, T>(
      this.#properties,
      this[Loose],
      this.#options,
      this.#policy,
    );
  }

  extend<E extends {
    [K in keyof E]: K extends keyof P ? never : Parsed<unknown>
  }>(extra: E | ObjectType<E, M>): ObjectType<Unpack<P & E>, M> {
    const properties = extra instanceof ObjectType ? extra.properties : extra;
    for (const key of Object.keys(properties)) {
      if (key in this.#properties) throw SE.extend_key_collision(key);
    }
    return new ObjectType(
      { ...this.#properties, ...properties } as Unpack<P & E>,
      this[Loose],
      this.#options,
      this.#policy,
    );
  }

  parse(u: unknown, options: ParseOptions = {}): Infer<this> {
    const x = resolve(u);
    const $options = is.defined(this[Loose])
      ? { ...this.#options, ...options, [Loose]: this[Loose] }
      : { ...this.#options, ...options };

    if (is.defined(x) && !is.dict(x)) {
      throw E.invalid_type(x, "object", $options);
    }

    const input: Dict = x ?? {};
    const out: Dict = {};
    if (this.#policy.closed === true) {
      for (const key of Object.keys(input)) {
        if (!Object.hasOwn(this.#properties, key)) {
          throw E.unknown_property(input[key], next(key, $options));
        }
      }
    }

    let count = 0;
    for (const k of Object.keys(this.#properties)) {
      const parsed = this.#properties[k].parse(input[k], next(k, $options));
      if (Object.prototype.propertyIsEnumerable.call(input, k) &&
          is.defined(input[k])) {
        count++;
      }
      if (is.defined(parsed)) out[k] = parsed;
    }
    const minimum = this.#policy.minimum;
    if (is.defined(minimum) && count < minimum) {
      throw E.too_small(
        input,
        `min ${minimum} properties`,
        $options[ParsedKey] ?? "",
      );
    }
    return out as never;
  }

  toJSON() {
    const properties: Dict<Serialized> = {};
    for (const [k, v] of Object.entries(this.#properties)) {
      properties[k] = v.toJSON();
    }
    return { type: "object" as const, properties };
  }
}
