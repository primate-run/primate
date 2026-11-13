import navigate from "primate/navigate";
import type {
  NavigationOptions as CoreNavigationOptions,
} from "@primate/core/navigate";
import type { NavigationOptions } from "primate/navigate";
// @ts-expect-error 0.46 exports the domain-named option type only
import type { NavigateOptions } from "primate/navigate";
type _LegacyNavigateOptions = NavigateOptions;
import is from "@rcompat/is";
import test from "@rcompat/test";

const typecheck = (_: () => void) => {};

typecheck(() => {
  const options: NavigationOptions = { replace: true };
  const core_options: CoreNavigationOptions = options;
  void navigate("/next", options);
  void core_options;
});

test.case("navigate public entrypoint exposes the callable API", assert => {
  assert(is.function(navigate)).true();
  assert(is.function(navigate.refresh)).true();
  assert(is.function(navigate.after)).true();
  assert(is.function(navigate.state)).true();
});
