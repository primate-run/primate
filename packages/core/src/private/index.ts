export type { default as App } from "#App";
export type { default as BuildApp } from "#build/App";
export type { Sidecar } from "#build/sidecar";
export type { default as Mode } from "#Mode";
export type { default as Module } from "#Module";
export type {
  BuildHook,
  ErrorHook,
  HandleHook,
  InitHook,
  RouteHook,
  ServeHook, default as Setup,
} from "#module/Setup";
export type {
  RequestError,
  RequestErrorFrame,
  RequestErrorPhase,
} from "#module/RequestError";
export type { default as RequestContentType } from "#request/ContentType";
export type { default as RequestBag } from "#request/RequestBag";
export type { default as RequestBody } from "#request/RequestBody";
export type { default as RequestFacade } from "#request/RequestFacade";
export type { default as RequestPublic } from "#request/RequestPublic";
export type { default as RequestView } from "#request/RequestView";
export type { default as ResponseFunction } from "#response/ResponseFunction";
export type { default as ResponseLike } from "#response/ResponseLike";
export type { default as ServeApp } from "#serve/App";
export type { default as Target } from "#target/Target";

import logger from "#logger";

const core = {
  logger,
  async try(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (cause) {
      logger("error").error(cause);
    }
  },
};

export default core;
