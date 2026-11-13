import response from "primate/response";
import type { ViewResponse } from "@primate/core/client";
import type {
  ResponseDeferred as CoreResponseDeferred,
} from "@primate/core/response";
import type { ResponseDeferred, ResponseFunction } from "primate/response";
import type { ServeApp } from "primate/serve";
import test from "@rcompat/test";

// @ts-expect-error 0.46 uses ResponseDeferred instead
import type { Deferred } from "primate/response";
// @ts-expect-error the serving app belongs to primate/serve
import type { ServeApp as ResponseServeApp } from "primate/response";
// @ts-expect-error frontend integration types belong to @primate/core/client
import type { ViewResponse as LegacyViewResponse } from "primate/response";
type _LegacyDeferred = Deferred<number>;
type _LegacyServeApp = ResponseServeApp;
type _LegacyViewResponse = LegacyViewResponse;

const typecheck = (_: () => void) => {};

typecheck(() => {
  const deferred: ResponseDeferred<number> = response.defer(42);
  const core_deferred: CoreResponseDeferred<number> = deferred;
  const respond: ResponseFunction = (app: ServeApp) => app.respond(null);
  const view: ViewResponse = () => respond;
  void deferred;
  void core_deferred;
  void respond;
  void view;
});

test.case("response and serve expose only their own runtime values",
  async assert => {
    assert(Object.keys(await import("primate/response"))).equals(["default"]);
    assert(Object.keys(await import("primate/serve"))).equals(["default"]);
  });
