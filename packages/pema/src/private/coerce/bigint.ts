import is from "@rcompat/is";

export default function coerce_bigint(x: unknown) {
  if (is.numeric(x)) {
    // Retain non-finite rejection and bound exponent expansion. This number
    // is only an eligibility check, never the source of the bigint value.
    if (!is.finite(Number(x))) return x;

    const [coefficient, exponent = "0"] = x.trim().toLowerCase().split("e");
    const [whole, fraction = ""] = coefficient.split(".");
    const digits = whole + fraction;
    if (/^[+-]?0+$/.test(digits)) return 0n;

    const shift = Number(exponent) - fraction.length;
    if (shift >= 0) return BigInt(digits) * 10n ** BigInt(shift);

    // A decimal shift may discard only zeroes, never a fractional value.
    const end = digits.length + shift;
    if (end <= 0 || /[1-9]/.test(digits.slice(end))) return x;
    return BigInt(digits.slice(0, end));
  }

  // Number inputs have already acquired JavaScript's precision semantics.
  if (is.int(x)) return BigInt(x);

  // bigint or invalid
  return x;
}
