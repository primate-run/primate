import type { LogHook } from "#module/Setup";
import cli from "@rcompat/cli";
import errors from "@rcompat/error";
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

type Level = keyof typeof levels;

export type LogEntry = {
  level: Level;
  message: string;
};

function run_hooks(level: Level, message: string, hooks: LogHook[]) {
  for (const hook of hooks) {
    hook({ level, message });
  }
}

// param is intentionally relaxed and not Schema.input
function logger(level: string = "warn", hooks: LogHook[] = []) {
  const n = levels[Schema.parse(level)];

  return {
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

export default logger;
