import is from "@rcompat/is";

type BodyLimits = { limit: number; uploadLimit: number };

const defaults: BodyLimits = { limit: 1_048_576, uploadLimit: 16_777_216 };

function valid(value: number) {
  return is.int(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER;
}

const body_limits = { defaults, valid };

export type { BodyLimits };
export default body_limits;
