import render from "#render";
import test from "@rcompat/test";

test.case("renders a nonempty props object", assert => {
  assert(render("<p>${message}</p>", { message: "hello" }))
    .equals("<p>hello</p>");
});

test.case("escapes nested string results at the output boundary", assert => {
  const template = "<p>${nested.values[0]}</p><p>${nested.values[1]}</p>";
  const output = render(template, {
    nested: { values: ["<tag> & text", `single ' and double "`] },
  });

  assert(output).equals(
    "<p>&lt;tag&gt; &amp; text</p>"
    + "<p>single &#x27; and double &quot;</p>",
  );
});

test.case("evaluates expressions against unmodified props", assert => {
  const message = "<tag>";
  const template = "<p>${message === '<tag>'}:${message}</p>";

  assert(render(template, { message }))
    .equals("<p>true:&lt;tag&gt;</p>");
});

test.case("stringifies arrays, null and undefined", assert => {
  const output = render("<p>${values[0]}:${values[1]}:${typeof missing}</p>", {
    values: [1, null],
    missing: undefined,
  });

  assert(output).equals("<p>1:null:undefined</p>");
});

test.case("does not require JSON-serializable props", assert => {
  const props: Record<string, unknown> = {};
  props.self = props;
  props.bigint = 1n;

  assert(render("<p>${self === self}:${bigint}</p>", props))
    .equals("<p>true:1</p>");
});

test.case("escapes values produced by the expression itself", assert => {
  const template = "<p>${'<tag> & \"quoted\"'}</p>";

  assert(render(template, {}))
    .equals("<p>&lt;tag&gt; &amp; &quot;quoted&quot;</p>");
});

test.case("escapes quoted attribute values", assert => {
  const template = '<p title="${message}">content</p>';

  assert(render(template, { message: `"quoted" & <tag>` }))
    .equals(`<p title="&quot;quoted&quot; &amp; &lt;tag&gt;">content</p>`);
});

for (const tag of ["script", "style", "template", "textarea"]) {
  test.case(`keeps ${tag} contents literal`, assert => {
    const template = `<${tag}>${"${message}"}</${tag}><p>${"${message}"}</p>`;

    assert(render(template, { message: "<tag>" }))
      .equals(`<${tag}>${"${message}"}</${tag}><p>&lt;tag&gt;</p>`);
  });
}

test.case("keeps escaped interpolation syntax literal", assert => {
  assert(render("<p>\\${message}</p>", { message: "ignored" }))
    .equals("<p>${message}</p>");
});

test.case("does not restore slot-like interpolated text", assert => {
  const template = "<textarea>literal</textarea><p>${value}</p>";

  assert(render(template, { value: "__SLOT_0__" }))
    .equals("<textarea>literal</textarea><p>__SLOT_0__</p>");
});

test.case("does not restore slot-like quoted attributes", assert => {
  const shielded = `<textarea>" onmouseover="alert(1)</textarea>`;
  const template = `${shielded}<div title="${"${value}"}">safe</div>`;

  assert(render(template, { value: "__SLOT_0__" }))
    .equals(`${shielded}<div title="__SLOT_0__">safe</div>`);
});

test.case("preserves out-of-range slot-like text", assert => {
  assert(render("<p>${value}</p>", { value: "__SLOT_9__" }))
    .equals("<p>__SLOT_9__</p>");
});
