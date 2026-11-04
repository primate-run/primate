import error from "@rcompat/error";
import is from "@rcompat/is";

const MAX_INT = Number.MAX_SAFE_INTEGER;
const t = error.template;

function kind_of(x: unknown) {
  if (is.null(x)) return "null";
  if (is.date(x)) return "Date";
  if (is.url(x)) return "URL";
  if (is.blob(x)) return "Blob";
  return typeof x;
}

function db_missing() {
  return t`database missing`;
}
function store_directory_missing() {
  return t`store directory missing`;
}
function store_directory_empty() {
  return t`store directory empty`;
}
function store_table_required() {
  return t`store ${"table"} required`;
}
function unregistered_schema() {
  return t`no store registered for schema`;
}
function record_not_found(field: string, value: string | number | bigint) {
  return t`no record with ${field} = ${value}`;
}
function key_duplicate(key: string) {
  return t`key ${key} already exists`;
}
function table_not_found(table: string) {
  return t`table ${table} not found`;
}
type RecordCountInvalidContext =
  "get" | "lock" | "update" | "delete" | "count";
function record_number_invalid(n: number, context: RecordCountInvalidContext) {
  return t`${context}: record number invalid (${n} instead of 1)`;
}
function return_invalid(got: unknown,
  expected: string,
  context: RecordCountInvalidContext) {
  return t`${context} returned ${typeof got}, expected ${expected}`;
}

const STORE = error.coded({
  db_missing,
  store_directory_missing,
  store_directory_empty,
  store_table_required,
  unregistered_schema,
  record_not_found,
  record_number_invalid,
  return_invalid,
  key_duplicate,
  table_not_found,
});

function pk_undefined(store: string) {
  return t`${store}: store has no primary key`;
}
function pk_immutable(pk: string) {
  return t`primary key ${pk} cannot be updated`;
}
function pk_duplicate(pk: string) {
  return t`primary key ${pk} already exists`;
}
function pk_invalid(pk: unknown) {
  return t`pk value ${pk} (${kind_of(pk)}) does not match the expected type`;
}
function pk_required(table: string) {
  return t`primary key is required but has generate=${false} in table ${table}`;
}
function pk_multiple_pks(first: string, second: string) {
  return t`multiple primary keys: ${first}, ${second}`;
}
function pk_invalid_type(datatype: string) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`primary key type ${datatype} not allowed; use unsigned integers, p.uuid, or a manual string`;
}
function pk_string_generated() {
  return t`string primary keys require generate=${false}`;
}

const PK = error.coded({
  pk_undefined,
  pk_immutable,
  pk_duplicate,
  pk_invalid,
  pk_required,
  pk_multiple_pks,
  pk_invalid_type,
  pk_string_generated,
});

type Context = "select" | "where" | "sort" | "insert" | "set" | "unbind";

function field_unknown(field: string, context: Context) {
  return t`${field}: unknown field on ${context}`;
}
function field_duplicate(field: string, context: Context) {
  return t`${field}: duplicate field on ${context}`;
}
function field_required(operator: string) {
  return t`${operator}: at least one field required`;
}
function field_undefined(field: string, context: Context) {
  return t`${field}: undefined value on ${context}`;
}
function fields_unknown(fields: string[]) {
  return t`unknown fields ${fields}`;
}

const FIELD = error.coded({
  field_unknown,
  field_duplicate,
  field_required,
  field_undefined,
  fields_unknown,
});

function null_not_allowed(field: string) {
  return t`${field}: null not allowed`;
}

const NULL = error.coded({
  null_not_allowed,
});

function wrong_type(
  type:
    | "string" | "number" | "bigint" | "boolean"
    | "url" | "date" | "blob" | "array",
  field: string,
  got: unknown,
  op = "value",
) {
  return t`${field}: ${op} requires ${type}, got ${kind_of(got)}`;
}

function operator_unknown(field: string, operator: string) {
  return t`${field}: unknown operator ${operator}`;
}
function operator_empty(field: string) {
  return t`${field}: empty operator`;
}
function operator_scalar(field: string) {
  return t`${field}: operator requires scalar value`;
}
function operator_empty_in(key: string) {
  return t`$in operator on ${key} requires a non-empty array`;
}

const OPERATOR = error.coded({
  operator_unknown,
  operator_empty,
  wrong_type,
  operator_scalar,
  operator_empty_in,
});

function sort_empty() {
  return t`empty sort`;
}
function sort_invalid() {
  return t`sort invalid`;
}
function sort_invalid_value(field: string, value: unknown) {
  return t`${field}: invalid sort value, received ${kind_of(value)}`;
}
function select_empty() {
  return t`empty select`;
}
function select_invalid() {
  return t`invalid select`;
}
function limit_invalid() {
  return t`invalid limit`;
}
function first_limit_invalid() {
  return t`${"first"} does not accept ${"limit"}`;
}
function select_invalid_value(index: number, x: unknown) {
  return t`select[${index}]: must be string, received ${kind_of(x)}`;
}
function where_required() {
  return t`where required`;
}
function where_invalid() {
  return t`where invalid`;
}
function where_invalid_value(field: string, value: unknown) {
  return t`${field}: invalid where value, received ${kind_of(value)}`;
}
function set_empty() {
  return t`empty set on update`;
}
function offset_invalid() {
  return t`offset must be a non-negative integer`;
}
function offset_requires_limit() {
  return t`offset requires limit to be set`;
}

const QUERY = error.coded({
  sort_empty,
  sort_invalid,
  sort_invalid_value,
  select_empty,
  select_invalid,
  select_invalid_value,
  where_required,
  where_invalid,
  where_invalid_value,
  set_empty,
  limit_invalid,
  first_limit_invalid,
  offset_invalid,
  offset_requires_limit,
});

function relation_unknown(relation: PropertyKey) {
  return t`unknown relation ${relation}`;
}
function relation_requires_pk(type: "target" | "parent") {
  return t`relation loading requires ${type} primary key`;
}
function relation_table_mismatch(expected: string, actual: string) {
  return t`relation table mismatch: expected ${expected}, got ${actual}`;
}
function relation_store_required(name: PropertyKey) {
  return t`relation ${name} requires a store`;
}

const RELATION = error.coded({
  relation_unknown,
  relation_requires_pk,
  relation_table_mismatch,
  relation_store_required,
});

function option_unknown(option: string) {
  return t`unknown option ${option}`;
}
function identifier_invalid(identifier: string) {
  return t`invalid identifier ${identifier}`;
}
function count_with_invalid() {
  return t`${"count"} and ${"with"} are mutually exclusive`;
}
function count_overflow(table: string, count: unknown) {
  return t`${table}: count overflow, received ${count} (max ${MAX_INT})`;
}
function migration_directory_missing() {
  return t`missing ${"migrations"} directory`;
}
function migration_store_conflict(message: string) {
  return t`multiple migratable stores share the same table:\n${message}`;
}
function migration_file_exists(file: string) {
  return t`migration file ${file} already exists`;
}
function unapplied_migrations() {
  return t`You have unapplied migrations.
— Show migration status ${"build/migrate.js status"}
- Apply pending migrations ${"build/migrate.js apply"}
- During development use ${
  "primate migration status"
} or ${"primate migration apply"}`;
}
function migration_id_invalid(id: unknown) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Migration ID ${String(id)} must be 8 lowercase hexadecimal characters.`;
}
function migration_declaration_invalid() {
  return t`Migration module must export an app.migrate() declaration.`;
}
function migration_parents_invalid(id: string) {
  return t`Migration ${id} parents must be an array.`;
}
function migration_parent_invalid(id: string, parent: unknown) {
  return t`Migration ${id} has malformed parent ${String(parent)}.`;
}
function migration_parent_duplicate(id: string) {
  return t`Migration ${id} lists a parent more than once.`;
}
function migration_run_invalid(id: string) {
  return t`Migration ${id} run must be a function.`;
}
function migration_id_duplicate(id: string, files: string[]) {
  return t`Migration ID ${id} is used by multiple files: ${files.join(", ")}.`;
}
function migration_parent_missing(id: string, parent: string) {
  return t`Migration ${id} references missing parent ${parent}.`;
}
function migration_cycle(ids: string[]) {
  return t`Migration graph contains a cycle involving: ${ids.join(", ")}.`;
}
function migration_root_count(ids: string[]) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Migration graph must have exactly one root; found ${ids.length}: ${ids.join(", ")}.`;
}
function migration_applied_unknown(id: string) {
  return t`Migration ledger contains unknown applied ID ${id}.`;
}
function migration_applied_parent_missing(id: string, parent: string) {
  return t`Applied migration ${id} has unapplied parent ${parent}.`;
}
function migration_apply_locked(table: string, lock: string, acquired: Date) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Migration operation for ${table} is locked since ${acquired.toISOString()}. If no migration process is running, inspect the ledger and upgrade plan, remove the apply row from ${lock}, and retry.`;
}
function migration_database_unsupported(name: string) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`${name} cannot be used as migrations.db because it cannot provide atomic cross-process migration claims. Remove the migrations configuration; existing migration ledgers have no automatic transfer path.`;
}
function migration_legacy_duplicate(id: number) {
  return t`Multiple legacy migration files use number ${id}.`;
}
function migration_legacy_missing() {
  return t`No numbered 0.42 migration files were found.`;
}
function migration_legacy_invalid(file: string) {
  return t`Legacy migration filename has an unsafe number: ${file}.`;
}
function migration_upgrade_plan_invalid() {
  return t`The saved migration upgrade plan is invalid.`;
}
function migration_upgrade_declarations_mismatch() {
  return t`Migration declarations do not match the saved upgrade plan.`;
}
function migration_upgrade_declaration_mismatch(file: string) {
  return t`Migration ${file} does not match its saved upgrade mapping.`;
}
function migration_upgrade_ledger_already_string() {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Migration ledger already uses string IDs but the upgrade plan is incomplete.`;
}
function migration_upgrade_ledger_type(types: string) {
  return t`Migration ledger ID has unsupported type ${types}.`;
}
function migration_upgrade_ledger_schema() {
  return t`Nonempty migration ledger does not expose a supported ID column.`;
}
function migration_upgrade_ledger_unknown(id: number) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Migration ledger contains legacy ID ${id} with no conversion mapping.`;
}
function migration_upgrade_ledger_snapshot_mismatch() {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Migration ledger does not match the saved upgrade snapshot; restore the ledger from backup or explicitly remove the saved plan after verifying the current ledger.`;
}
function migration_upgrade_ledger_verify() {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Converted migration ledger failed verification; restore from the saved plan or database backup.`;
}
function migration_upgrade_recovery_mismatch(lock: string) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Migration upgrade recovery state in ${lock} does not match this conversion plan. Restore the matching .primate-042-upgrade.json or restore the database backup before retrying.`;
}
function migration_upgrade_recovery_pending(lock: string, acquired: Date) {
  // Preserve this diagnostic as one translatable template.
  // eslint-disable-next-line @stylistic/max-len
  return t`Migration upgrade recovery in ${lock} is incomplete since ${acquired.toISOString()}. Retry the matching migration upgrade before checking status or applying migrations.`;
}
function sql_placeholder_missing(key: string) {
  return t`parameter ${key} has no matching placeholder in query`;
}
function sql_input_missing(key: string) {
  return t`query placeholder ${key} has no matching parameter`;
}
function batch_parameters_exceeded(limit: number, count: number) {
  return t`bulk insert requires ${count} parameters, exceeding limit ${limit}`;
}
function sequence_exhausted(table: string, field: string) {
  return t`sequence ${table}.${field} is exhausted`;
}
function transaction_unsupported(name: string) {
  return t`${name} does not support transactions`;
}
function transaction_required() {
  return t`store lock requires an active transaction`;
}
function transaction_nested() {
  return t`nested transactions on the same database are not supported`;
}
function transaction_stale() {
  return t`transaction scope is no longer active`;
}

const MISC = error.coded({
  option_unknown,
  identifier_invalid,
  count_with_invalid,
  count_overflow,
  migration_directory_missing,
  migration_store_conflict,
  migration_file_exists,
  migration_id_invalid,
  migration_declaration_invalid,
  migration_parents_invalid,
  migration_parent_invalid,
  migration_parent_duplicate,
  migration_run_invalid,
  migration_id_duplicate,
  migration_parent_missing,
  migration_cycle,
  migration_root_count,
  migration_applied_unknown,
  migration_applied_parent_missing,
  migration_apply_locked,
  migration_database_unsupported,
  migration_legacy_duplicate,
  migration_legacy_missing,
  migration_legacy_invalid,
  migration_upgrade_plan_invalid,
  migration_upgrade_declarations_mismatch,
  migration_upgrade_declaration_mismatch,
  migration_upgrade_ledger_already_string,
  migration_upgrade_ledger_schema,
  migration_upgrade_ledger_type,
  migration_upgrade_ledger_unknown,
  migration_upgrade_ledger_snapshot_mismatch,
  migration_upgrade_ledger_verify,
  migration_upgrade_recovery_mismatch,
  migration_upgrade_recovery_pending,
  unapplied_migrations,
  sql_placeholder_missing,
  sql_input_missing,
  batch_parameters_exceeded,
  sequence_exhausted,
  transaction_unsupported,
  transaction_required,
  transaction_nested,
  transaction_stale,
});

const errors = {
  ...STORE,
  ...PK,
  ...FIELD,
  ...NULL,
  ...OPERATOR,
  ...QUERY,
  ...RELATION,
  ...MISC,
};

export type Code = keyof typeof errors;

const coded_errors = Object.assign(errors, { Code: error.names(errors) });

export default coded_errors;
