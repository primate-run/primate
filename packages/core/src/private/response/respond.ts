import E from "#errors";
import binary from "#response/binary";
import json from "#response/json";
import $null from "#response/null";
import redirect from "#response/redirect";
import type ResponseFunction from "#response/ResponseFunction";
import type ResponseLike from "#response/ResponseLike";
import text from "#response/text";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import type { UnknownFunction } from "@rcompat/type";

type ReadonlyFunctions = ReadonlyArray<UnknownFunction>;
type UnknownResponseFunction = ResponseFunction<unknown, unknown>;

type MatchResult<T extends ReadonlyFunctions> = {
  [K in keyof T]:
  readonly [
    T[K],
    T[K] extends (arg: unknown) => arg is infer R ?
    (arg: R) => UnknownResponseFunction :
    T[K] extends (arg: unknown) => boolean ?
    (arg: unknown) => UnknownResponseFunction :
    (...args: unknown[]) => unknown,
  ]
};

function match<T extends ReadonlyFunctions>(m: MatchResult<T>): MatchResult<T> {
  return m;
}
// [if, then]
const guesses = match([
  [is.null, $null],
  [is.url, value => redirect(value.toString(), { allowExternal: true })],
  [fs.isStream, value => binary(value)],
  [is.response, value => _ => value],
  [is.dict, json],
  [is.array, json],
  [is.string, text],
]);

function guess(value: unknown): UnknownResponseFunction | void {
  const found = guesses.find(([_if]) => _if(value))?.[1](value as never);
  if (is.undefined(found)) throw E.response_invalid_body(`${value}`);
  return found;
};

export default (result: ResponseLike): UnknownResponseFunction =>
  // Preserve response signature despite the broad function type.
  // eslint-disable-next-line no-restricted-syntax
  typeof result === "function"
    ? result
    : guess(result) as UnknownResponseFunction;
