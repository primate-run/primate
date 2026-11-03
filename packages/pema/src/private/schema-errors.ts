import error from "@rcompat/error";

const t = error.template;

const errors = error.coded({
  unique_subtype_not_primitive: (subtype: string) =>
    t`unique: subtype ${subtype} must be primitive`,
  min_negative: (limit: number) =>
    t`min: ${limit} must be nonnegative`,
  max_negative: (limit: number) =>
    t`max: ${limit} must be nonnegative`,
  length_not_finite: (from: number, to: number) =>
    t`length: ${from} and ${to} must be finite numbers`,
  length_not_positive: (from: number, to: number) =>
    t`length: ${from} and ${to} must be nonnegative`,
  length_not_integer: (from: number, to: number) =>
    t`length: ${from} and ${to} must be integers`,
  length_from_exceeds_to: (from: number, to: number) =>
    t`length: ${from} must not exceed ${to}`,
  min_limit_not_finite: (limit: number) =>
    t`min: limit ${limit} must be a finite number`,
  min_limit_not_integer: (limit: number) =>
    t`min: limit ${limit} must be an integer`,
  max_limit_not_finite: (limit: number) =>
    t`max: limit ${limit} must be a finite number`,
  max_limit_not_integer: (limit: number) =>
    t`max: limit ${limit} must be an integer`,
  extend_key_collision: (key: string) =>
    t`extend: key ${key} already exists and cannot be overridden`,
  union_at_least_two_members: () =>
    t`union type must have at least two members`,
  enum_invalid_key: (key: string) =>
    t`enum: key ${key} must be SCREAMING_SNAKE_CASE`,
});

export type Code = keyof typeof errors;
const Code = Object.fromEntries(
  Object.keys(errors).map(k => [k, k]),
) as { [K in Code]: K };
const schema_errors = Object.assign(errors, { Code });

export default schema_errors;
