import type As from "#db/As";
import type DataDict from "#db/DataDict";
import type PK from "#db/PK";
import type Sort from "#db/Sort";
import type Types from "#db/Types";
import type With from "#db/With";
import type { Dict, MaybePromise } from "@rcompat/type";
import type { DataType } from "pema";

export interface SchemaDiff {
  add: Types;
  drop: string[];
  rename: [string, string][];
};

type MaybeTable = Dict<(keyof DataType)[]> | null;
type PKConfig = {
  name: PK;
  generate: boolean;
};

export type Schema = {
  create(name: string, pk: PKConfig, types: Types): MaybePromise<void>;
  delete(name: string): MaybePromise<void>;
  introspect(name: string, pk?: PK): MaybePromise<MaybeTable>;
  alter(name: string, diff: SchemaDiff): MaybePromise<void>;
};

/** Common controls supported by database drivers that own a connection pool. */
export type PoolOptions = {
  /** Maximum connections in the pool. Integer from 1 to 65,535. */
  max?: number;
  /**
   * Connection-establishment timeout in milliseconds. Integer from 1 to
   * 2,147,483,647.
   */
  connectTimeout?: number;
  /**
   * Idle timeout in milliseconds. Integer from 0 to 2,147,483,647; see the
   * driver for `0` behavior.
   */
  idleTimeout?: number;
};

/** Overrides for a separately owned database instance. */
export type ForkOptions = {
  pool?: PoolOptions;
};

export type DBCapabilities = {
  migrations?: {
    supported: false;
    name: string;
  };
  transactions?: {
    supported: false;
    name: string;
  };
};

/** A transaction whose uncommitted async disposal rolls it back. */
export interface Transaction extends AsyncDisposable {
  commit(): Promise<void>;
  end(): Promise<void>;
}

/** Store executor pinned to a driver-owned transaction resource. */
export interface TransactionExecutor extends DB {
  lock(as: As, args: {
    where: DataDict;
    fields?: string[];
    with?: With;
  }): MaybePromise<Dict[]>;
}

/** Driver-owned transaction lifecycle used by the Core scope manager. */
export type DriverTransaction<Executor extends TransactionExecutor =
  TransactionExecutor> = {
    executor: Executor;
    commit(): MaybePromise<void>;
    rollback(): MaybePromise<void>;
  };

/** Database exposing explicit scoped transactions. */
export interface TransactionalDB<Client = unknown> extends DB<Client> {
  transaction(): Promise<Transaction>;
}

export default interface DB<Client = unknown> {
  schema: Schema;

  readonly capabilities?: DBCapabilities;

  close(): MaybePromise<void>;

  readonly client: Client;

  create<O extends Dict>(as: As, record: Dict): MaybePromise<O>;

  createMany<O extends Dict>(
    as: As,
    records: readonly Dict[],
  ): MaybePromise<O[]>;

  sequence?(as: As, records: readonly Dict[]): MaybePromise<Dict[]>;

  read(as: As, args: {
    count: true;
    where: Dict;
    with?: never;
  }): MaybePromise<number>;

  read(as: As, args: {
    where: Dict;
    fields?: string[];
    limit?: number;
    offset?: number;
    sort?: Sort;
    with?: With;
  }): MaybePromise<Dict[]>;

  update(as: As, args: {
    set: Dict;
    where: Dict;
  }): MaybePromise<number>;

  delete(as: As, args: { where: Dict }): MaybePromise<number>;
}

/** Database that can create another instance with an independent lifecycle. */
export interface ForkableDB<
  Client = unknown,
  Fork extends DB<Client> = DB<Client>,
> extends DB<Client> {
  fork(options?: ForkOptions): Fork;
}
