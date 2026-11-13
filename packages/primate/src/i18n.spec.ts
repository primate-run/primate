import type { I18NConfig as CoreI18NConfig } from "@primate/core/i18n";
import test from "@rcompat/test";
import type { I18NConfig } from "primate/i18n";

const typecheck = (_: () => void) => {};

typecheck(() => {
  const config: I18NConfig<{ en: { greeting: string } }> = {
    defaultLocale: "en",
    locales: { en: { greeting: "Hello" } },
  };
  const core: CoreI18NConfig<{ en: { greeting: string } }> = config;
  void core;
});

test.case("primate/i18n keeps its type export out of runtime",
  async assert => {
    assert(Object.keys(await import("primate/i18n"))).equals(["default"]);
  });
