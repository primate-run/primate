import boot from "#client/boot";
import type {
  ClientMethod,
  FormAction,
  FormActionArguments,
  FormActionResult,
  FormActionValues,
  FormFieldName,
  FormFieldValue,
  FormInit,
  FormView,
  MethodMeta,
} from "#client/create-form";
import createForm, { form_field_value } from "#client/create-form";
import type Data from "#client/Data";
import {
  get as get_modules,
  subscribe as subscribe_modules,
} from "#client/modules";
import navigate from "#client/navigate";
import type { NavigateOptions } from "#client/navigate";
import type {
  NavigationEventDetail,
  NavigationListener,
  NavigationSource,
} from "#client/navigation-event";
import navigation_event from "#client/navigation-event";
import type Publish from "#client/Publish";
import type Render from "#client/Render";
import submit from "#client/submit";
import toValidated from "#client/to-validated";
import validateField from "#client/validate-field";
import type ValidateInit from "#client/ValidateInit";
import type ValidateUpdater from "#client/ValidateUpdater";
import type ValidationError from "#client/ValidationError";
import type ViewResponse from "#client/ViewResponse";

const client = {
  boot,
  navigate: navigate.go,
  onNavigation: navigation_event.after,
  refresh: navigate.refresh,
  submit,
  createForm,
  formFieldValue: form_field_value,
  validateField,
  toValidated,
};

export { get_modules as getModules, subscribe_modules as subscribeModules };

export default client;

export type {
  ClientMethod, Data,
  FormAction,
  FormActionArguments,
  FormActionResult,
  FormActionValues,
  FormFieldName,
  FormFieldValue,
  FormInit,
  FormView, MethodMeta, Publish,
  Render,
  ValidateInit,
  ValidateUpdater,
  ValidationError,
  NavigateOptions,
  NavigationEventDetail,
  NavigationListener,
  NavigationSource,
  ViewResponse,
};
