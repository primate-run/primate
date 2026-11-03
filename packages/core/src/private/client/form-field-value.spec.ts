import create_form from "#client/create-form";
import test from "@rcompat/test";

test.case("form field values follow typed bracket paths", assert => {
  const values = {
    enabled: true,
    labels: ["first", "second"],
    nested: { name: "Primate" },
    records: { account: { enabled: false } },
  };

  assert(create_form.form_field_value(values, "enabled")).equals(true);
  assert(create_form.form_field_value(values, "nested[name]"))
    .equals("Primate");
  assert(create_form.form_field_value(values, "labels[1]")).equals("second");
  assert(create_form.form_field_value(values, "records[account][enabled]"))
    .equals(false);
});
