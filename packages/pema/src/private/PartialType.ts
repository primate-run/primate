import DefaultType from "#DefaultType";
import E from "#errors";
import type Infer from "#Infer";
import Loose from "#Loose";
import type Mode from "#Mode";
import type ObjectPolicy from "#ObjectPolicy";
import ParsedKey from "#ParsedKey";
import ParseError from "#ParseError";
import type ParseIssue from "#ParseIssue";
import type ParseOptions from "#ParseOptions";
import type Partialable from "#Partialable";
import join from "#path/join";
import next from "#path/next";
import resolve from "#resolve";
import SE from "#schema-errors";
import type DefaultTrait from "#trait/Default";
import VirtualType from "#VirtualType";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

type InferPartial<D extends Partialable> = {
  -readonly [K in keyof D]?: NonNullable<Infer<D[K]>>;
};

export default class PartialType<
  D extends Partialable,
  M extends Mode = undefined,
> extends VirtualType<D, InferPartial<D>, "PartialType">
  implements DefaultTrait<InferPartial<D>> {
  #spec: D;
  #policy: ObjectPolicy;
  [Loose]: M;

  constructor(spec: D, mode?: M, policy: ObjectPolicy = {}) {
    super();
    this.#spec = spec;
    this[Loose] = mode as M;
    this.#policy = policy;
  }

  get name() {
    return "partial" as const;
  }

  get schema() {
    return this.#spec;
  }

  default(value: (() => InferPartial<D>) | InferPartial<D>) {
    return new DefaultType(this, value);
  }

  closed() {
    return new PartialType<D, M>(
      this.#spec,
      this[Loose],
      { ...this.#policy, closed: true },
    );
  }

  min(limit: number) {
    if (!is.finite(limit)) throw SE.min_limit_not_finite(limit);
    if (limit < 0) throw SE.min_negative(limit);
    if (!is.int(limit)) throw SE.min_limit_not_integer(limit);
    return new PartialType<D, M>(
      this.#spec,
      this[Loose],
      { ...this.#policy, minimum: limit },
    );
  }

  parse(u: unknown, options: ParseOptions = {}): InferPartial<D> {
    const x = resolve(u);

    if (!is.dict(x)) throw E.invalid_type(x, "object", options);

    const input = x;
    const out: Dict = {};
    const issues: ParseIssue[] = [];

    if (this.#policy.closed === true) {
      for (const key of Object.keys(input)) {
        if (!Object.hasOwn(this.#spec, key)) {
          throw E.unknown_property(input[key], next(key, options));
        }
      }
    }

    let count = 0;
    for (const key of Object.keys(this.#spec)) {
      // skip missing/undefined keys (partial semantics)
      if (!Object.prototype.propertyIsEnumerable.call(input, key) ||
          is.undefined(input[key])) continue;

      try {
        const parsed = this.#spec[key].parse(input[key], next(key, options));
        count++;
        if (is.defined(parsed)) out[key] = parsed;
      } catch (e) {
        if (ParseError.is(e)) {
          // child already rebased to /<key> via nextOptions -> just collect
          if (e.issues.length > 0) issues.push(...e.issues);
        } else {
          // wrap non-ParseError into a properly-pathed issue at /<key>
          const message = e && is.string((e as any).message)
            ? (e as any).message
            : String(e);
          issues.push({
            input: input[key],
            type: "invalid_type",
            message: message,
            path: join(options[ParsedKey] ?? "", key),
          });
        }
      }
    }

    if (issues.length > 0) throw new ParseError(issues);

    const minimum = this.#policy.minimum;
    if (is.defined(minimum) && count < minimum) {
      throw E.too_small(
        input,
        `min ${minimum} properties`,
        options[ParsedKey] ?? "",
      );
    }

    return out as unknown as InferPartial<D>;
  }

  toJSON() {
    return { type: this.name, of: { type: "string" as const } };
  }
}
