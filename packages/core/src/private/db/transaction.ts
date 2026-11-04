import type As from "#db/As";
import type DataDict from "#db/DataDict";
import type DB from "#db/DB";
import type With from "#db/With";
import type {
  DriverTransaction,
  Transaction,
  TransactionExecutor,
} from "#db/DB";
import E from "#db/errors";
import storage from "#db/storage";
import type { TransactionScopes, TransactionState } from "#db/storage";
import is from "@rcompat/is";
import type { MaybePromise } from "@rcompat/type";

type Open<Executor extends TransactionExecutor> =
  () => MaybePromise<DriverTransaction<Executor>>;

const empty = new Map<DB, TransactionState>();

function scope_error(state: TransactionState) {
  return state.phase === "opening" || state.phase === "active"
    ? E.transaction_nested()
    : E.transaction_stale();
}

function recover(
  state: TransactionState,
  scopes: TransactionScopes | undefined,
) {
  if (state.phase !== "open_failed") return scopes;
  return restore(state);
}

function restore(state: TransactionState) {
  const scopes = storage.getStore();
  if (scopes?.get(state.db) !== state) return scopes;
  const restored = new Map(scopes);
  restored.delete(state.db);
  storage.enterWith(restored.size === 0 ? empty : restored);
  return restored;
}

async function rollback(state: TransactionState) {
  const driver = state.driver;
  if (state.phase !== "active" || is.undefined(driver)) return;
  state.phase = "rolling_back";
  try {
    await driver.rollback();
    state.phase = "rolled_back";
    for (const listener of state.listeners ?? []) listener("rolled_back");
  } catch (error) {
    state.phase = "failed";
    for (const listener of state.listeners ?? []) listener("failed");
    throw error;
  }
}

function handle(state: TransactionState): Transaction {
  let ending: Promise<void> | undefined;
  const end = () => {
    restore(state);
    return ending ??= rollback(state);
  };

  return {
    async commit() {
      const driver = state.driver;
      if (state.phase !== "active" || is.undefined(driver)) {
        throw E.transaction_stale();
      }
      state.phase = "committing";
      try {
        await driver.commit();
        state.phase = "committed";
        for (const listener of state.listeners ?? []) listener("committed");
      } catch (error) {
        state.phase = "active";
        throw error;
      }
    },
    end,
    [Symbol.asyncDispose]: end,
  };
}

function start<Executor extends TransactionExecutor>(
  db: DB,
  open: Open<Executor>,
): Promise<Transaction> {
  let parent = storage.getStore();
  const inherited = parent?.get(db);
  if (is.defined(inherited)) {
    parent = recover(inherited, parent);
    if (parent?.get(db) === inherited) {
      return Promise.reject(scope_error(inherited));
    }
  }

  const state: TransactionState = { db, parent, phase: "opening" };
  const scopes = new Map(parent);
  scopes.set(db, state);
  storage.enterWith(scopes);

  let opening: MaybePromise<DriverTransaction<Executor>>;
  try {
    opening = open();
  } catch (error) {
    state.phase = "open_failed";
    restore(state);
    return Promise.reject(error);
  }

  return Promise.resolve(opening).then(driver => {
    state.driver = driver;
    state.phase = "active";
    return handle(state);
  }, error => {
    state.phase = "open_failed";
    restore(state);
    throw error;
  });
}

function resolve(db: DB): DB {
  const scopes = storage.getStore();
  const state = scopes?.get(db);
  if (is.undefined(state)) return db;
  if (state.phase === "open_failed") {
    recover(state, scopes);
    return db;
  }
  if (state.phase !== "active" || is.undefined(state.driver)) {
    throw E.transaction_stale();
  }
  return state.driver.executor;
}

/** Register a session lifecycle observer on this DB's active scope, if any. */
function observe(
  db: DB,
  listener: (outcome: "committed" | "rolled_back" | "failed") => void,
) {
  const state = storage.getStore()?.get(db);
  if (is.undefined(state)) return false;
  if (state.phase !== "active") throw E.transaction_stale();
  (state.listeners ??= new Set()).add(listener);
  return true;
}

async function lock(db: DB, as: As, args: {
  where: DataDict;
  fields?: string[];
  with?: With;
}) {
  const capability = db.capabilities?.transactions;
  if (capability?.supported === false) {
    throw E.transaction_unsupported(capability.name);
  }

  const scopes = storage.getStore();
  const state = scopes?.get(db);
  if (is.undefined(state)) throw E.transaction_required();
  if (state.phase === "open_failed") {
    recover(state, scopes);
    throw E.transaction_required();
  }
  if (state.phase !== "active" || is.undefined(state.driver)) {
    throw E.transaction_stale();
  }
  return await state.driver.executor.lock(as, args);
}

function unsupported(name: string): Promise<never> {
  return Promise.reject(E.transaction_unsupported(name));
}

const transaction = { lock, observe, resolve, start, unsupported };

export default transaction;
