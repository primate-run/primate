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
import * as React from "react";
import is from "@rcompat/is";

type FormView<Values extends Dict, Result = unknown> = {
  id: string;
  submitting: boolean;
  submitted: boolean;
  result: Result | null;
  submit: React.SubmitEventHandler<HTMLFormElement>;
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
  const controller = React.useMemo(() => core.createForm({
    ...form_init,
    ...is.defined(action) && {
      action: action as (args: {
        body: unknown;
        path?: Dict<string>;
      }) => Promise<Response>,
      contentType,
    },
  }), []);
  const values = React.useMemo(() => initial ?? {} as Values, []);
  const snapshot = React.useSyncExternalStore(
    notify => controller.subscribe(() => notify()),
    controller.read,
    controller.read,
  );
  const submit = React.useCallback<React.SubmitEventHandler<HTMLFormElement>>(
    event => {
      controller.submit({
        preventDefault: () => event.preventDefault(),
        stopPropagation: () => event.stopPropagation(),
        currentTarget: event.currentTarget,
        submitter: event.nativeEvent.submitter,
      } as unknown as Event);
    },
    [controller],
  );
  return React.useMemo(() => {
    const view: FormView<Values> = {
      id: snapshot.id,
      submitting: snapshot.submitting,
      submitted: snapshot.submitted,
      result: snapshot.result,
      submit,
      errors: snapshot.errors.form,
      field(name) {
        const key = name as string;
        const errors = snapshot.errors.fields[key] ?? [];
        return {
          name: key,
          value: core.formFieldValue(values, name),
          error: errors[0] ?? null,
          errors,
        };
      },
    };
    return view;
  }, [snapshot, submit, values]);
}

export default form;
