import type RequestFacade from "#request/RequestFacade";
import type { RequestErrorFrame } from "#request/frames";
import type { MaybePromise } from "@rcompat/type";

export type RequestErrorPhase =
  | "match"
  | "handler"
  | "layout"
  | "render"
  | "error-handler"
  | "handle";

/** An unexpected failure observed while serving one request. */
export type RequestError = {
  /** The original value thrown by application or framework code. */
  readonly cause: unknown;
  /** Original application source frames, relative to the application root. */
  readonly frames: readonly RequestErrorFrame[];
  /** Stable request-processing phase in which the failure occurred. */
  readonly phase: RequestErrorPhase;
  /** Request facade whose context remains active while observers run. */
  readonly request: RequestFacade;
  /** Matched route template, such as `/users/[id]`, when known. */
  readonly route?: string;
};

export type ErrorHook = (error: RequestError) => MaybePromise<void>;

export type { RequestErrorFrame };
