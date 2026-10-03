import type {
  FormAction,
  FormActionArguments,
  FormActionResult,
  FormActionValues,
  FormFieldName,
  FormFieldValue,
  FormInit,
  FormView,
  MethodMeta,
} from "@primate/core/client";
import client from "@primate/core/client";
import type { Dict } from "@rcompat/type";
import type { Readable } from "svelte/store";
import { writable } from "svelte/store";
import is from "@rcompat/is";

type SvelteFormView<Values extends Dict, Result = unknown> = {
  id: string;
  submitting: boolean;
  submitted: boolean;
  result: Result | null;
  submit: (event?: Event) => Promise<void>;
  errors: readonly string[];
  field: <Name extends FormFieldName<Values>>(name: Name) => {
    name: string;
    value: FormFieldValue<Values, Name>;
    error: string | null;
    errors: readonly string[];
  };
};

type Initial<Values extends Dict> = FormInit<Values> & { initial?: Values };

/**
 * Creates a reactive form bound to a route action.
 *
 * Dynamic route actions require a second argument containing their typed
 * `path`. Static route actions may omit it.
 *
 * @example `client.form(route.post)`
 * @example `client.form(route.post, { path: { project } })`
 */
function form<Action extends FormAction>(
  action: Action,
  ...[init]: FormActionArguments<Action>
): Readable<SvelteFormView<
  FormActionValues<Action>,
  FormActionResult<Action>
>>;
function form<Values extends Dict>(
  init: Initial<Values>,
): Readable<SvelteFormView<Values>>;
function form(init?: FormInit): Readable<SvelteFormView<Dict>>;
function form<Values extends Dict = Dict>(
  action_or_init?: FormAction | Initial<Values>,
  maybe_init?: Initial<Values>,
) {
  const is_action = is.function(action_or_init);
  const { initial, ...form_init } = (
    is_action ? (maybe_init ?? {}) : (action_or_init ?? {})
  ) as Initial<Values>;
  const action = is_action ? action_or_init : undefined;
  const contentType = is_action
    ? (action_or_init as MethodMeta).contentType
    : undefined;
  const controller = client.createForm({
    ...form_init,
    ...(is.defined(action) && {
      action: action as (args: {
        body: unknown;
        path?: Dict<string>;
      }) => Promise<Response>,
      contentType,
    }),
  });
  const values = initial ?? {} as Values;
  const make_view = (snapshot: FormView): SvelteFormView<Values> => {
    const form_errors = snapshot.errors.form;
    return {
      id: snapshot.id,
      submitting: snapshot.submitting,
      submitted: snapshot.submitted,
      result: snapshot.result,
      submit: controller.submit,
      errors: form_errors,
      field(name) {
        const key = name as string;
        const errors = snapshot.errors.fields[key] ?? [];
        return {
          name: key,
          value: client.formFieldValue(values, name),
          error: errors[0] ?? null,
          errors,
        };
      },
    };
  };
  const initial_view = make_view({
    ...controller.read(),
    submit: controller.submit,
  });
  const { subscribe, set } = writable<SvelteFormView<Values>>(initial_view);
  controller.subscribe(snapshot => {
    set(make_view({
      ...snapshot,
      submit: controller.submit,
    }));
  });
  return { subscribe };
}

export default form;
