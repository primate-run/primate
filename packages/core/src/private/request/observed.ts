import is from "@rcompat/is";
const original = Symbol("original request failure");

type Observed = { [original]: unknown };

/**
 * Retains an original thrown value behind a framework error used for logging.
 */
function retain<T extends object>(error: T, cause: unknown): T {
  Object.defineProperty(error, original, { value: cause });
  return error;
}

/** Returns the application value retained behind a framework logging error. */
function original_cause(cause: unknown) {
  return is.object(cause) && original in cause
    ? (cause as Observed)[original]
    : cause;
}

const observed = { original_cause, retain };

export default observed;
