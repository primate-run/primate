import { signal } from "@angular/core";
import type {
  BridgedTranslator,
  HeadlessTranslator,
  LocaleOf,
  RestoreState,
  SetLocaleOf,
} from "@primate/core/i18n";
import { getModules, subscribeModules } from "@primate/core/client";

export default function i18n<const T extends HeadlessTranslator>(
  source: T,
): BridgedTranslator<T> {
  const version = signal(0);

  let restored = false;
  let restored_state: RestoreState | undefined;

  const current_state = () => getModules().i18n;

  const restore_from_state = () => {
    const next = current_state();

    if (restored && next === restored_state) return;

    restored = true;
    restored_state = next;
    source.restore(next);
  };

  const depend = () => {
    version();
    restore_from_state();
  };

  const restore = (next: RestoreState | undefined = current_state()) => {
    const before = source.locale.get();

    restored = true;
    restored_state = next;
    source.restore(next);

    if (source.locale.get() !== before) version.update(value => value + 1);
  };

  const get = () => {
    depend();
    return source.locale.get() as LocaleOf<T>;
  };

  const set = (locale: SetLocaleOf<T>) => {
    const before = source.locale.get();

    source.locale.set(locale);

    if (source.locale.get() !== before) version.update(value => value + 1);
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

  restore();
  subscribeModules(modules => { restore(modules.i18n); });

  return value;
}
