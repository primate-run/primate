import type {
  FormAction,
  FormActionArguments,
  FormActionResult,
  FormActionValues,
  FormFieldName,
  FormFieldValue,
  FormInit,
  MethodMeta,
} from "@primate/core/client";
import core from "@primate/core/client";
import type { Dict } from "@rcompat/type";
import { onUnmounted, shallowRef } from "vue";
import is from "@rcompat/is";

type FormView<Values extends Dict, Result = unknown> = {
  id: string;
  submitting: boolean;
  submitted: boolean;
  result: Result | null;
  submit: (event?: Event) => Promise<void>;
  errors: string[];
  field: <Name extends FormFieldName<Values>>(name: Name) => {
    name: string;
    value: FormFieldValue<Values, Name>;
    error: string | null;
    errors: string[];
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
): FormView<FormActionValues<Action>, FormActionResult<Action>>;
function form<Values extends Dict>(init: Initial<Values>): FormView<Values>;
function form(init?: FormInit): FormView<Dict>;
function form<Values extends Dict = Dict>(
  action_or_init?: FormAction | Initial<Values>,
  maybe_init?: Initial<Values>,
): FormView<Values> {
  const is_action = is.function(action_or_init);
  const { initial, ...form_init } = (
    is_action ? (maybe_init ?? {}) : (action_or_init ?? {})
  ) as Initial<Values>;
  const action = is_action ? action_or_init : undefined;
  const contentType = is_action
    ? (action_or_init as MethodMeta).contentType
    : undefined;
  const controller = core.createForm({
    ...form_init,
    ...is.defined(action) && {
      action: action as (args: {
        body: unknown;
        path?: Dict<string>;
      }) => Promise<Response>,
      contentType,
    },
  });
  const values = initial ?? {} as Values;
  const snapshot = shallowRef(controller.read());
  const unsubscribe = controller.subscribe(next => {
    snapshot.value = next;
  });
  onUnmounted(unsubscribe);
  return {
    get id() {
      return snapshot.value.id;
    },
    get submitting() {
      return snapshot.value.submitting;
    },
    get submitted() {
      return snapshot.value.submitted;
    },
    get result() {
      return snapshot.value.result;
    },
    submit(event?: Event) {
      return controller.submit(event);
    },
    get errors() {
      return snapshot.value.errors.form;
    },
    field(name) {
      const key = name as string;
      const errors = snapshot.value.errors.fields[key] ?? [];
      return {
        name: key,
        value: core.formFieldValue(values, name),
        error: errors[0] ?? null,
        errors,
      };
    },
  };
}

export default form;
