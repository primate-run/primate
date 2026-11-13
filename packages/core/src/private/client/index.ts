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
import create_form from "#client/create-form";
import type Data from "#client/Data";
import modules from "#client/modules";
import navigate from "#client/navigate";
import type { NavigationOptions } from "#client/navigate";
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
  createForm: create_form,
  formFieldValue: create_form.form_field_value,
  getModules: modules.get,
  subscribeModules: modules.subscribe,
  validateField,
  toValidated,
};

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
  NavigationOptions,
  NavigationEventDetail,
  NavigationListener,
  NavigationSource,
  ViewResponse,
};
