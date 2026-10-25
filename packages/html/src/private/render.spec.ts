import render from "#render";
import is from "@rcompat/is";
import test from "@rcompat/test";

test.case("renders a nonempty props object", assert => {
  assert(render("<p>${message}</p>", { message: "hello" }))
    .equals("<p>hello</p>");
});

test.case("deeply escapes string values", assert => {
  const template = "<p>${nested.values[0]}</p><p>${nested.values[1]}</p>";
  const output = render(template, {
    nested: { values: ["<tag> & text", `single ' and double "`] },
  });

  assert(output).equals(
    "<p>&lt;tag&gt; &amp; text</p>"
    + "<p>single &#x27; and double &quot;</p>",
  );
});

test.case("preserves arrays, null and omitted undefined properties", assert => {
  const output = render("<p>${values[0]}:${values[1]}:${typeof missing}</p>", {
    values: [1, null],
    missing: undefined,
  });

  assert(output).equals("<p>1:null:undefined</p>");
});

test.case("rejects cyclic props", assert => {
  const props: Record<string, unknown> = {};
  props.self = props;
  let error: unknown;

  try {
    render("<p>${self}</p>", props);
  } catch (caught) {
    error = caught;
  }

  assert(is.error(error)).true();
  if (!is.error(error)) return;
  assert(error.message).equals(
    "render(): props must be JSON-serializable for escaping",
  );
});

test.case("rejects other non-serializable props", assert => {
  assert(() => render("<p>${value}</p>", { value: 1n })).throws(
    "render(): props must be JSON-serializable for escaping",
  );
});
