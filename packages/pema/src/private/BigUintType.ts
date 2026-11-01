import type BigUintDataType from "#BigUintDataType";
import coerce from "#coerce/bigint";
import CoerceKey from "#CoerceKey";
import NumericType from "#NumericType";
import type Storable from "#Storable";

export default class BigUintType<
  T extends BigUintDataType = "u64",
  L extends boolean | undefined = undefined,
  G extends boolean = false,
> extends NumericType<T, bigint, "BigUintType", L, G>
  implements Storable<T> {
  [CoerceKey] = coerce;

  sequence(): BigUintType<T, L, true> {
    return this.with({ sequence: true }) as unknown as BigUintType<T, L, true>;
  }

  default<S extends bigint>(value: (() => S) | S) {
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
    return "bigint";
  }
}
