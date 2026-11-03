import extract_issues from "#client/extract-issues";
import navigate from "#client/navigate";
import navigation_event from "#client/navigation-event";
import storage from "#client/storage";
import submit from "#client/submit";
import transport from "#client/transport";
import http from "@rcompat/http";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";
import type { Issue, JSONPayload } from "pema";

type FormId = string;
type FieldErrors = string[];

type FormErrors = {
  form: FieldErrors;
  fields: Dict<FieldErrors>;
};

type FormSnapshot<Result = unknown> = {
  id: FormId;
  submitting: boolean;
  submitted: boolean;
  result: Result | null;
  errors: FormErrors;
};

export type FormView<Result = unknown> = FormSnapshot<Result> & {
  submit: (event?: Event) => Promise<void>;
};

type FormSubscriber<
  Result = unknown,
> = (snapshot: FormSnapshot<Result>) => void;

export type MethodMeta = {
  contentType?: string;
};

export type ClientMethod<
  Values extends Dict = Dict,
  Path extends Dict = Dict,
  _Result = unknown,
> = MethodMeta &
  ((args: {
    body: Values;
    path: Path;
    headers?: HeadersInit;
  }) => Promise<Response>);

export type FormAction = MethodMeta &
  ((args: never) => Promise<Response>) & {
    _result?: unknown;
  };

type FormActionArgument<Action extends FormAction> =
  Action extends (args: infer Argument) => Promise<Response>
  ? NonNullable<Argument>
  : never;

export type FormActionValues<Action extends FormAction> =
  FormActionArgument<Action> extends { body: infer Values extends Dict }
  ? Values
  : Dict;

type FormActionPath<Action extends FormAction> =
  FormActionArgument<Action> extends { path: infer Path extends Dict }
  ? Path
  : never;

export type FormActionResult<Action extends FormAction> =
  Action extends { _result?: infer Result } ? Result : unknown;

type FormFieldPath<Value, Depth extends unknown[] = []> =
  Depth["length"] extends 8
    ? never
    : NonNullable<Value> extends readonly (infer Item)[]
      ? `[${number}]` | `[${number}]${FormFieldPath<Item, [...Depth, unknown]>}`
      : NonNullable<Value> extends object
        ? {
          [Key in keyof NonNullable<Value> & string]:
            | `[${Key}]`
            | `[${Key}]${FormFieldPath<
              NonNullable<Value>[Key],
              [...Depth, unknown]
            >}`;
        }[keyof NonNullable<Value> & string]
        : never;

export type FormFieldName<Values extends Dict> = {
  [Name in keyof Values & string]:
    | Name
    | `${Name}${FormFieldPath<Values[Name]>}`;
}[keyof Values & string];

type NestedFieldValue<Value, Path extends string> =
  Path extends `[${infer Key}]${infer Rest}`
    ? NonNullable<Value> extends readonly (infer Item)[]
      ? Key extends `${number}`
        ? Rest extends "" ? Item : NestedFieldValue<Item, Rest>
        : never
      : Key extends keyof NonNullable<Value>
        ? Rest extends ""
          ? NonNullable<Value>[Key]
          : NestedFieldValue<NonNullable<Value>[Key], Rest>
        : never
    : Value;

export type FormFieldValue<
  Values extends Dict,
  Name extends FormFieldName<Values>,
> = Name extends keyof Values
  ? Values[Name]
  : Name extends `${infer Root}${infer Path}`
    ? Root extends keyof Values
      ? NestedFieldValue<Values[Root], Path>
      : never
    : never;

function form_field_value<
  Values extends Dict,
  Name extends FormFieldName<Values>,
>(values: Values, name: Name): FormFieldValue<Values, Name> {
  const parts = String(name).match(/^[^[]+|(?<=\[)[^\]]*(?=\])/gu) ?? [];
  let value: unknown = values;
  for (const part of parts) {
    if (!is.dict(value) && !is.array(value)) return undefined as never;
    value = value[part as keyof typeof value];
  }
  return value as FormFieldValue<Values, Name>;
}

type FormActionInit<Action extends FormAction> = Omit<
  FormInit<FormActionValues<Action>>,
  "action" | "contentType"
> & {
  initial?: FormActionValues<Action>;
};

export type FormActionArguments<Action extends FormAction> =
  [FormActionPath<Action>] extends [never]
  ? [init?: FormActionInit<Action> & { path?: never }]
  : [init: FormActionInit<Action> & { path: FormActionPath<Action> }];

export type FormInit<Values = unknown> = {
  id?: string;
  method?: "POST" | "PUT" | "PATCH" | "DELETE";
  url?: string;
  headers?: Dict<string>;
  action?: (args: {
    body: Values;
    path?: Dict<string>;
    headers?: HeadersInit;
  }) => Promise<Response>;
  contentType?: string;
  path?: Dict<string>;
  serialize?: (form: FormData) => Values;
};

type FormController<Result = unknown> = {
  // reactive-like API for wrappers
  subscribe(fn: FormSubscriber<Result>): () => void;

  // sync read of current state
  read(): FormSnapshot<Result>;

  // submit DOM form
  submit(event?: Event): Promise<void>;

  get id(): FormId;
};

function decode_pointer_segment(segment: string) {
  // decode JSON Pointer: ~1 -> /, ~0 -> ~
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

function pointer_to_fieldname(path: string): string {
  // if server didn't send a pointer, assume it's already a field name
  if (!path.startsWith("/")) return path;

  // root pointer "" is handled before calling this
  // "/" is not a valid root pointer, but treat as form-level
  if (path === "/") return "";

  const segments = path.split("/").slice(1).map(decode_pointer_segment);

  if (segments.length === 0 || segments[0] === "") return "";

  let name = segments[0];
  for (let i = 1; i < segments.length; i++) {
    name += `[${segments[i]}]`;
  }
  return name;
}

function content_type_body<Values>(
  contentType: string | undefined,
  form_data: FormData,
  serialize?: (form: FormData) => Values,
): Values {
  if (is.defined(serialize)) return serialize(form_data);
  if (contentType === "application/json") {
    return Object.fromEntries(form_data) as Values;
  }
  if (contentType === "multipart/form-data") return form_data as Values;
  // default: application/x-www-form-urlencoded
  return new URLSearchParams(
    form_data as unknown as Record<string, string>,
  ) as Values;
}

function form_data_body(form_data: FormData): FormData | URLSearchParams {
  for (const value of form_data.values()) {
    if (is.file(value) && value.size > 0) return form_data;
  }
  return new URLSearchParams(form_data as unknown as Record<string, string>);
}

function submission_body<Values>(
  init: FormInit<Values>,
  form_data: FormData,
): BodyInit {
  if (is.undefined(init.contentType)) return form_data_body(form_data);
  const body = content_type_body(init.contentType, form_data, init.serialize);
  if (init.contentType === "application/json") return JSON.stringify(body);
  if (init.contentType === "application/x-www-form-urlencoded") {
    return body instanceof URLSearchParams
      ? body
      : new URLSearchParams(body as Dict<string>);
  }
  return body as BodyInit;
}

function submission_headers(contentType: string | undefined): HeadersInit {
  return is.undefined(contentType) || contentType === "multipart/form-data"
    ? {}
    : { "Content-Type": contentType };
}

async function redirect(response: Response, operation: number) {
  if (!response.redirected) return false;

  if (!transport.is_json(response)) {
    globalThis.location.assign(response.url);
    return true;
  }

  const { location, document } = globalThis;
  const scrollTop = document.scrollingElement?.scrollTop ?? 0;

  navigate.stage_state(operation, undefined);
  try {
    if (!await navigate.update(
      await response.json(),
      () => navigate.active(operation),
    )) return true;

    storage.new({
      hash: location.hash,
      pathname: location.pathname,
      scrollTop,
    });

    const url = new URL(response.url);
    storage.push(undefined, url.pathname + url.search);
    navigate.clear_state(operation);
    navigation_event.end("form");
  } finally {
    navigate.clear_state(operation);
  }

  return true;
}

function createForm<Result = unknown, Values = unknown>(
  init: FormInit<Values>,
): FormController<Result> {
  const id = init.id ?? `form-${crypto.randomUUID()}`;

  let snapshot: FormSnapshot<Result> = {
    id,
    submitting: false,
    submitted: false,
    result: null,
    errors: { form: [], fields: {} },
  };

  const subscribers = new Set<FormSubscriber<Result>>();
  let diagnosed_missing_form = false;

  function publish() {
    for (const s of subscribers) s(snapshot);
  }

  function setSubmitting(submitting: boolean) {
    snapshot = { ...snapshot, submitting };
    publish();
  }

  function setErrors(issues: Issue[]) {
    const by_field: Dict<string[]> = {};
    const form_errors: string[] = [];

    for (const issue of issues) {
      const path = issue.path as string | undefined;

      // no path or empty string -> form-level error
      if (is.undefined(path)) {
        form_errors.push(issue.message);
        continue;
      }

      const key = pointer_to_fieldname(path);

      // if normalizes to empty (e.g. "/"), treat as form-level
      if (key.length === 0) {
        form_errors.push(issue.message);
        continue;
      }

      (by_field[key] ??= []).push(issue.message);
    }

    snapshot = {
      ...snapshot,
      submitted: false,
      errors: {
        form: form_errors,
        fields: by_field,
      },
    };
    publish();
  }

  async function submit_form(event?: Event) {
    if (is.defined(event)) {
      event.preventDefault();
      event.stopPropagation();
    }

    const candidate = event?.currentTarget ?? document.getElementById(id);
    if (!(candidate instanceof HTMLFormElement)) {
      if (!diagnosed_missing_form) {
        console.warn(
          `Primate form submission skipped: no mounted <form id="${id}"> `
            + "was found. Eventless submit() requires a matching form.",
        );
        diagnosed_missing_form = true;
      }
      return;
    }
    const form_element = candidate;

    const method = init.method
      ?? form_element.method.toUpperCase() as FormInit["method"]
      ?? "POST";
    const url = init.url
      ?? form_element.getAttribute("action")
      ?? globalThis.location.href;
    const submitter = (event as SubmitEvent | undefined)?.submitter;
    const form_data = is.nullish(submitter)
      ? new FormData(form_element)
      : new FormData(form_element, submitter);

    setSubmitting(true);
    const operation = is.defined(init.action) ? navigate.begin() : undefined;

    try {
      const response = await (is.defined(init.action)
        ? init.action({
          body: content_type_body(init.contentType, form_data, init.serialize),
          path: init.path,
          headers: {
            Accept: http.MIME.APPLICATION_JSON,
            ...(init.headers ?? {}),
          },
        })
        : submit(
          url,
          submission_body(init, form_data),
          method,
          submission_headers(init.contentType),
        )
      );

      if (is.defined(operation) && !navigate.active(operation)) return;
      if (!is.defined(operation)
        && (response.redirected || transport.is_page(response))) return;
      if (is.defined(operation) && await redirect(response, operation)) return;

      if (response.ok) {
        // on success: clear errors, let the app decide what to do next
        // (redirect/reload)
        const result = response.status === 204
          ? null
          : await response.json() as Result;
        snapshot = {
          ...snapshot,
          submitted: true,
          result,
          errors: { form: [], fields: {} },
        };
        publish();
        return;
      }

      // all issues, all paths
      const issues = extract_issues(await response.json() as JSONPayload);
      setErrors(issues);
    } catch (error) {
      // network error
      setErrors([{
        type: "network_error",
        message: (error as Error).message,
        path: "",
      }]);
    } finally {
      setSubmitting(false);
      if (is.defined(operation)) navigate.finish(operation);
    }
  }

  function subscribe(fn: FormSubscriber<Result>) {
    subscribers.add(fn);
    fn(snapshot); // emit current
    return () => subscribers.delete(fn);
  }

  function read() {
    return snapshot;
  }

  return {
    subscribe,
    read,
    submit: submit_form,
    get id() {
      return snapshot.id;
    },
  };
}

createForm.form_field_value = form_field_value;

export default createForm;
