import type { LogHook } from "#module/Setup";
import cli from "@rcompat/cli";
import env from "@rcompat/env";
import errors from "@rcompat/error";
import io from "@rcompat/io";
import is from "@rcompat/is";
import p from "pema";

const Schema = p.union("error", "warn", "info", "trace").default("warn");

const levels = {
  error: 0,
  warn: 1,
  info: 2,
  trace: 3,
} as const;

function mark(strings: TemplateStringsArray, params: unknown[]) {
  return strings.reduce((acc, str, i) =>
    acc + (i > 0 ? cli.fg.bold(String(params[i - 1])) : "") + str, "");
}

function format(strings: TemplateStringsArray, params: unknown[]) {
  return strings.reduce((acc, str, i) =>
    acc + (i > 0 ? String(params[i - 1]) : "") + str, "");
}

type Level = keyof typeof levels | "deprecation";

export type Deprecation = {
  deprecated: string;
  message: string;
  replacement: string;
};

export type LogEntry = {
  level: Level;
  message: string;
};

type DeprecationScope = {
  entries: Deprecation[];
};

const deprecation_scope = new io.async.Context<DeprecationScope>();

function run_hooks(level: Level, message: string, hooks: LogHook[]) {
  for (const hook of hooks) {
    hook({ level, message });
  }
}

function deprecation(
  deprecated: string,
  replacement: string,
): Deprecation {
  return {
    deprecated,
    message: `${deprecated} is deprecated; use ${replacement} instead`,
    replacement,
  };
}

function orange(message: string) {
  return `\x1b[38;2;255;165;0m${message}\x1b[0m`;
}

function colors_enabled() {
  return io.isatty() && is.undefined(env.try("NO_COLOR"));
}

function print_deprecation(entry: Deprecation) {
  if (colors_enabled()) {
    cli.print(`${orange("[DEPRECATED]")} ${cli.fg.bold(entry.deprecated)}`
      + ` is deprecated; use ${cli.fg.bold(entry.replacement)} instead\n`);
  } else {
    cli.print(`[DEPRECATED] ${entry.message}\n`);
  }
}

function emit_deprecation(
  deprecated: string,
  replacement: string,
  hooks: LogHook[] = [],
) {
  const entry = deprecation(deprecated, replacement);
  deprecation_scope.getStore()?.entries.push(entry);
  print_deprecation(entry);
  run_hooks("deprecation", entry.message, hooks);
}

// param is intentionally relaxed and not Schema.input
function logger(level: string = "warn", hooks: LogHook[] = []) {
  const n = levels[Schema.parse(level)];
  const scope = deprecation_scope.getStore();

  return {
    get deprecations() {
      return [...(scope?.entries ?? [])];
    },

    get level() {
      return level;
    },

    print(strings: TemplateStringsArray, ...params: unknown[]) {
      cli.print(format(strings, params));
    },

    system(strings: TemplateStringsArray, ...params: unknown[]) {
      cli.print(`  ${format(strings, params)}\n`);
    },

    trace(strings: TemplateStringsArray, ...params: unknown[]) {
      if (n === levels.trace) {
        cli.print(cli.fg.blue("[TRACE]"), mark(strings, params), "\n");
      }
      run_hooks("trace", format(strings, params), hooks);
    },

    info(strings: TemplateStringsArray, ...params: unknown[]) {
      if (n >= levels.info) {
        cli.print(cli.fg.green("[INFO]"), mark(strings, params), "\n");
      }
      run_hooks("info", format(strings, params), hooks);
    },

    warn(strings: TemplateStringsArray, ...params: unknown[]) {
      if (n >= levels.warn) {
        cli.print(cli.fg.yellow("[WARN]"), mark(strings, params), "\n");
      }
      run_hooks("warn", format(strings, params), hooks);
    },

    deprecate(deprecated: string, replacement: string) {
      emit_deprecation(deprecated, replacement, hooks);
    },

    error(error: unknown) {
      if (errors.CodeError.is(error)) {
        cli.print(
          cli.fg.red("[ERROR]"),
          mark(error.strings, error.params),
          "\n",
        );
        run_hooks("error", format(error.strings, error.params), hooks);
      } else {
        console.error(error);
        run_hooks("error", (error as any).message, hooks);
      }
    },
  };
}

logger.Schema = Schema;
logger.deprecate = (deprecated: string, replacement: string) =>
  emit_deprecation(deprecated, replacement);
logger.scope = <T>(fn: () => T): T =>
  deprecation_scope.run({ entries: [] }, fn);

export default logger;
