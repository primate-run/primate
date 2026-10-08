import {
  replace_sql_parameters,
  sql_placeholders,
} from "#db/SQLDB";
import { Code } from "#db/errors";
import test from "@rcompat/test";

test.case("finds parameters outside SQL syntax", assert => {
  const query = `
    SELECT ':literal', "colon:name", value::jsonb
    FROM records
    WHERE first = :value OR second = :value
    -- ignored:line
    /* ignored:block */
    AND third = :other
  `;

  assert(sql_placeholders(query).map(({ name }) => name))
    .equals(["value", "value", "other"]);
});

test.case("ignores dollar quotes and backslash-escaped quotes", assert => {
  const query = "SELECT $$:plain$$, $tag$:tagged$tag$, "
    + "E'it\\'s :escaped', :value";

  assert(sql_placeholders(query).map(({ name }) => name)).equals(["value"]);
});

test.case("replaces parameters without changing other SQL", assert => {
  const query = "SELECT ':literal', value::text WHERE id = :id";
  const replaced = replace_sql_parameters(query, { id: 1 }, name => `$${name}`);

  assert(replaced).equals("SELECT ':literal', value::text WHERE id = $id");
});

test.case("preserves dollar-quoted and escaped-quote contents", assert => {
  const query = "SELECT $$:plain$$, $tag$:tagged$tag$, "
    + "E'it\\'s :escaped', :value";
  const replaced = replace_sql_parameters(
    query,
    { value: 1 },
    name => `$${name}`,
  );

  assert(replaced).equals(
    "SELECT $$:plain$$, $tag$:tagged$tag$, E'it\\'s :escaped', $value",
  );
});

test.case("rejects missing and extra parameters", assert => {
  assert(() => replace_sql_parameters("SELECT :id", undefined, String))
    .throws(Code.sql_input_missing);
  assert(() => replace_sql_parameters("SELECT 1", { id: 1 }, String))
    .throws(Code.sql_placeholder_missing);
});
