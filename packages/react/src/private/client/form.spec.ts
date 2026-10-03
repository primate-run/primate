import form from "#client/form";

const typecheck = (_: () => void) => {};

type StaticAction = ((args: {
  body: { email: string };
}) => Promise<Response>) & {
  _result?: { created: boolean };
};

type DynamicAction = ((args: {
  body: { role: string };
  path: { project: string };
}) => Promise<Response>) & {
  _result?: { updated: boolean };
};

type StructuredAction = ((args: {
  body: {
    enabled: boolean;
    labels: string[];
    nested: { name: string };
    records: Record<string, { enabled: boolean }>;
  };
}) => Promise<Response>);

declare const static_action: StaticAction;
declare const dynamic_action: DynamicAction;
declare const structured_action: StructuredAction;

typecheck(() => {
  const static_form = form(static_action);
  static_form.field("email");
  static_form.result?.created;

  const dynamic_form = form(dynamic_action, {
    path: { project: "primate" },
  });
  dynamic_form.field("role");
  dynamic_form.result?.updated;

  const structured_form = form(structured_action, {
    serialize(data) {
      return {
        enabled: data.has("enabled"),
        labels: data.getAll("label").map(String),
        nested: { name: String(data.get("name")) },
        records: {},
      };
    },
  });
  structured_form.field("nested");
  const nested = structured_form.field("nested[name]");
  const nested_value: string = nested.value;
  structured_form.field("labels[0]");
  structured_form.field("records[dynamic][enabled]");
  // @ts-expect-error nested fields must exist on the object
  structured_form.field("nested[nonexistent]");
  // @ts-expect-error scalar fields cannot have nested paths
  structured_form.field("enabled[nonexistent]");
  // @ts-expect-error arrays require numeric indices
  structured_form.field("labels[first]");
  // @ts-expect-error array items are scalar strings
  structured_form.field("labels[0][nonexistent]");
  void nested_value;

  // @ts-expect-error dynamic route forms require path parameters
  form(dynamic_action);
  // @ts-expect-error dynamic route forms require the declared path shape
  form(dynamic_action, { path: { repository: "primate" } });
  // @ts-expect-error dynamic route path values retain their declared types
  form(dynamic_action, { path: { project: 42 } });
  // @ts-expect-error static route forms do not accept path parameters
  form(static_action, { path: { project: "primate" } });
  // @ts-expect-error fields are inferred from the route body
  dynamic_form.field("missing");
  form(structured_action, {
    // @ts-expect-error serializers must return the route's declared body
    serialize: () => ({
      enabled: "yes",
      labels: [],
      nested: { name: "" },
      records: {},
    }),
  });
});
