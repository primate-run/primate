import coerce from "#coerce/int";
import CoerceKey from "#CoerceKey";
import NumericType from "#NumericType";
import type ParseOptions from "#ParseOptions";
import type Storable from "#Storable";
import type UintDataType from "#UintDataType";
import integer from "#validator/integer";
import port from "#validator/port";

export default class UintType<
  T extends UintDataType,
  L extends boolean | undefined = undefined,
  G extends boolean = false,
> extends NumericType<T, number, "UintType", L, G>
  implements Storable<T> {
  [CoerceKey] = coerce;

  sequence(): UintType<T, L, true> {
    return this.with({ sequence: true }) as unknown as UintType<T, L, true>;
  }

  default<S extends number>(value: (() => S) | S) {
    if (this.generated === "sequence") {
      throw new TypeError("a sequence cannot also have a default value");
    }
    return super.default(value);
  }

  optional() {
    if (this.generated === "sequence") {
      throw new TypeError("a sequence cannot be optional in stored output");
    }
    return super.optional();
  }

  get name() {
    return "number";
  }

  /**
  * Value is a non-privileged port number (1000 - 65535).
  */
  port() {
    return this.with({ validators: [port] });
  }

  parse(u: unknown, options: ParseOptions<number> = {}) {
    return super.parse(u, {
      ...options,
      validators: [integer],
    });
  }
}
