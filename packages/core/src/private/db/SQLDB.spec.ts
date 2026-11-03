import sql from "#db/SQLDB";
import E from "#db/errors";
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

  assert(sql.placeholders(query).map(({ name }) => name))
    .equals(["value", "value", "other"]);
});

test.case("ignores dollar quotes and backslash-escaped quotes", assert => {
  const query = "SELECT $$:plain$$, $tag$:tagged$tag$, "
    + "E'it\\'s :escaped', :value";

  assert(sql.placeholders(query).map(({ name }) => name)).equals(["value"]);
});

test.case("replaces parameters without changing other SQL", assert => {
  const query = "SELECT ':literal', value::text WHERE id = :id";
  const replaced = sql.replace_parameters(
    query,
    { id: 1 },
    name => `$${name}`,
  );

  assert(replaced).equals("SELECT ':literal', value::text WHERE id = $id");
});

test.case("preserves dollar-quoted and escaped-quote contents", assert => {
  const query = "SELECT $$:plain$$, $tag$:tagged$tag$, "
    + "E'it\\'s :escaped', :value";
  const replaced = sql.replace_parameters(
    query,
    { value: 1 },
    name => `$${name}`,
  );

  assert(replaced).equals(
    "SELECT $$:plain$$, $tag$:tagged$tag$, E'it\\'s :escaped', $value",
  );
});

test.case("rejects missing and extra parameters", assert => {
  assert(() => sql.replace_parameters("SELECT :id", undefined, String))
    .throws(E.Code.sql_input_missing);
  assert(() => sql.replace_parameters("SELECT 1", { id: 1 }, String))
    .throws(E.Code.sql_placeholder_missing);
});
