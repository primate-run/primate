import E from "#db/errors";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";
import type DB from "#db/DB";
import type { Parsed } from "pema";

export type WordChar =
  | "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j" | "k" | "l" | "m"
  | "n" | "o" | "p" | "q" | "r" | "s" | "t" | "u" | "v" | "w" | "x" | "y" | "z"
  | "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "K" | "L" | "M"
  | "N" | "O" | "P" | "Q" | "R" | "S" | "T" | "U" | "V" | "W" | "X" | "Y" | "Z"
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "_";

type WordStart = Exclude<WordChar,
  "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9">;

export type ReadWord<S extends string, Acc extends string = ""> =
  S extends `${infer C extends WordChar}${infer Rest}`
  ? ReadWord<Rest, `${Acc}${C}`>
  : Acc;

type Word<S extends string> = ReadWord<S> extends infer W extends string
  ? W extends "" ? never : W
  : never;

type Quoted<S extends string, Q extends "'" | "\"" | "`"> =
  S extends `\\${infer _Escaped}${infer Rest}`
  ? Quoted<Rest, Q>
  : S extends `${infer C}${infer Rest}`
  ? C extends Q
  ? Rest extends `${Q}${infer After}`
  ? Quoted<After, Q>
  : ExtractPlaceholders<Rest>
  : Quoted<Rest, Q>
  : never;

type DollarBody<S extends string, Delimiter extends string> =
  S extends `${string}${Delimiter}${infer Rest}`
  ? ExtractPlaceholders<Rest>
  : never;

type DollarTag<
  S extends string,
  Tag extends string,
  Original extends string,
> = S extends `$${infer Rest}`
  ? DollarBody<Rest, `$${Tag}$`>
  : S extends `${infer C extends WordChar}${infer Rest}`
  ? DollarTag<Rest, `${Tag}${C}`, Original>
  : ExtractPlaceholders<Original>;

type DollarQuoted<S extends string> =
  S extends `$${infer Rest}`
  ? DollarBody<Rest, "$$">
  : S extends `${infer C extends WordStart}${infer Rest}`
  ? DollarTag<Rest, C, S>
  : ExtractPlaceholders<S>;

type LineComment<S extends string> =
  S extends `${string}\n${infer Rest}` ? ExtractPlaceholders<Rest> : never;

type BlockComment<S extends string> =
  S extends `${string}*/${infer Rest}` ? ExtractPlaceholders<Rest> : never;

export type ExtractPlaceholders<S extends string> =
  S extends `${infer C}${infer Rest}`
  ? C extends "'" | "\"" | "`"
  ? Quoted<Rest, C>
  : C extends "-"
  ? Rest extends `-${infer After}`
  ? LineComment<After>
  : ExtractPlaceholders<Rest>
  : C extends "/"
  ? Rest extends `*${infer After}`
  ? BlockComment<After>
  : ExtractPlaceholders<Rest>
  : C extends "$"
  ? DollarQuoted<Rest>
  : C extends ":"
  ? Rest extends `:${infer After}`
  ? ExtractPlaceholders<After>
  : Word<Rest> | ExtractPlaceholders<Rest>
  : ExtractPlaceholders<Rest>
  : never;

export type SQLParameters<Q extends string> = string extends Q
  ? Dict
  : { [K in ExtractPlaceholders<Q>]: unknown };

type ParameterOption<Q extends string> =
  string extends Q
  ? { params?: Dict }
  : [ExtractPlaceholders<Q>] extends [never]
  ? { params?: never }
  : { params: SQLParameters<Q> };

export type SQLOptions<
  Q extends string,
  O extends Parsed<unknown> | undefined = undefined,
> = {
  query: Q;
  output?: O;
} & ParameterOption<Q>;

export type SQLResult<O extends Parsed<unknown> | undefined> =
  Promise<O extends Parsed<unknown> ? O["infer"] : void>;

type Placeholder = { end: number; name: string; start: number };

const word = /\w/u;
const dollar_delimiter = /^\$(?:[a-zA-Z_]\w*)?\$/u;

/** Named parameters outside SQL strings, identifiers, and comments. */
function sql_placeholders(query: string): Placeholder[] {
  const placeholders: Placeholder[] = [];
  let quote = "";
  let dollar_quote = "";

  for (let index = 0; index < query.length; index++) {
    const char = query[index];
    const next = query[index + 1];

    if (dollar_quote !== "") {
      if (query.startsWith(dollar_quote, index)) {
        index += dollar_quote.length - 1;
        dollar_quote = "";
      }
      continue;
    }

    if (quote !== "") {
      if (char === "\\" && index + 1 < query.length) {
        index++;
        continue;
      }
      if (char === quote) {
        if (next === quote) index++;
        else quote = "";
      }
      continue;
    }

    if (char === "'" || char === "\"" || char === "`") {
      quote = char;
      continue;
    }
    if (char === "$") {
      const delimiter = query.slice(index).match(dollar_delimiter)?.[0];
      if (is.defined(delimiter)) {
        dollar_quote = delimiter;
        index += delimiter.length - 1;
        continue;
      }
    }
    if (char === "-" && next === "-") {
      index = query.indexOf("\n", index + 2);
      if (index === -1) break;
      continue;
    }
    if (char === "/" && next === "*") {
      index = query.indexOf("*/", index + 2);
      if (index === -1) break;
      index++;
      continue;
    }
    if (char !== ":" || next === ":" || query[index - 1] === ":"
      || index + 1 >= query.length || !word.test(next)) continue;

    let end = index + 2;
    while (end < query.length && word.test(query[end])) end++;
    placeholders.push({ start: index, end, name: query.slice(index + 1, end) });
    index = end - 1;
  }

  return placeholders;
}

function replace_sql_parameters(
  query: string,
  params: Dict | undefined,
  replace: (name: string) => string,
) {
  const placeholders = sql.placeholders(query);
  const names = new Set(placeholders.map(({ name }) => name));
  const keys = Object.keys(params ?? {});

  for (const key of keys) {
    if (!names.has(key)) throw E.sql_placeholder_missing(key);
  }
  for (const name of names) {
    if (is.undefined(params) || !(name in params)) {
      throw E.sql_input_missing(name);
    }
  }

  let result = "";
  let offset = 0;
  for (const placeholder of placeholders) {
    result += query.slice(offset, placeholder.start)
      + replace(placeholder.name);
    offset = placeholder.end;
  }
  return result + query.slice(offset);
}

export interface SQLDB<Client = unknown> extends DB<Client> {
  sql(query: string): Promise<void>;
  sql<Q extends string, O extends Parsed<unknown> | undefined = undefined>(
    options: SQLOptions<Q, O>,
  ): SQLResult<O>;
}

const sql = {
  placeholders: sql_placeholders,
  replace_parameters: replace_sql_parameters,
};

export default sql;
