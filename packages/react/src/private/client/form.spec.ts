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

declare const static_action: StaticAction;
declare const dynamic_action: DynamicAction;

typecheck(() => {
  const static_form = form(static_action);
  static_form.field("email");
  static_form.result?.created;

  const dynamic_form = form(dynamic_action, {
    path: { project: "primate" },
  });
  dynamic_form.field("role");
  dynamic_form.result?.updated;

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
});
