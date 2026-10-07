import type {
  BridgedTranslator,
  HeadlessTranslator,
  LocaleOf,
  RestoreState,
  SetLocaleOf,
} from "@primate/core/i18n";
import { getModules, subscribeModules } from "@primate/core/client";
import { ref } from "vue";

export default function i18n<const T extends HeadlessTranslator>(
  source: T,
): BridgedTranslator<T> {
  const version = ref(0);

  const notify = () => { version.value += 1; };

  const depend = () => {
    void version.value;
  };

  const restore = (next?: RestoreState) => {
    const before = source.locale.get();

    source.restore(next);

    if (source.locale.get() !== before) notify();
  };

  const get = () => {
    depend();
    return source.locale.get() as LocaleOf<T>;
  };
  const set = (locale: SetLocaleOf<T>) => {
    const before = source.locale.get();

    source.locale.set(locale);

    if (source.locale.get() !== before) {
      notify();
    }
  };

  const value = ((...args: Parameters<T>) => {
    depend();
    return source(...args);
  }) as BridgedTranslator<T>;

  value.defaultLocale = source.defaultLocale;
  value.locales = source.locales;
  value.catalogs = source.catalogs;
  value.currency = source.currency;
  value.locale = { get, set };
  value.restore = restore;

  restore(getModules().i18n);

  subscribeModules(modules => { restore(modules.i18n); });

  return value;
}
