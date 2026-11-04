import type DB from "#db/DB";
import type { DriverTransaction, TransactionExecutor } from "#db/DB";
import io from "@rcompat/io";

export type TransactionPhase =
  | "opening"
  | "open_failed"
  | "active"
  | "committing"
  | "committed"
  | "rolling_back"
  | "rolled_back"
  | "failed";

export type TransactionState = {
  db: DB;
  parent?: TransactionScopes;
  phase: TransactionPhase;
  driver?: DriverTransaction<TransactionExecutor>;
  listeners?: Set<(outcome: "committed" | "rolled_back" | "failed") => void>;
};

export type TransactionScopes = ReadonlyMap<DB, TransactionState>;

export default new io.async.Context<TransactionScopes>();
