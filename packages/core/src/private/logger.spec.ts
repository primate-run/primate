import type { LogEntry } from "#logger";
import logger from "#logger";
import cli from "@rcompat/cli";
import env from "@rcompat/env";
import io from "@rcompat/io";
import test from "@rcompat/test";

type Print = typeof cli.print;

function capture(options: { color: boolean; no_color?: boolean }) {
  const original = {
    isatty: io.isatty,
    print: cli.print,
    try: env.try,
  };
  let output = "";
  io.isatty = () => options.color;
  env.try = key => key === "NO_COLOR" && options.no_color === true
    ? "1"
    : undefined;
  cli.print = ((...messages: string[]) => {
    output += messages.join(" ");
    return true;
  }) as Print;

  return {
    output: () => output,
    restore() {
      io.isatty = original.isatty;
      cli.print = original.print;
      env.try = original.try;
    },
  };
}

test.case("emits every runtime deprecation without retaining it", assert => {
  const captured = capture({ color: false });
  const entries: LogEntry[] = [];
  try {
    const log = logger("error", [entry => entries.push(entry)]);
    log.deprecate("old API", "new API");
    log.deprecate("old API", "new API");

    assert(log.deprecations).equals([]);
    assert(entries).equals([
      {
        level: "deprecation",
        message: "old API is deprecated; use new API instead",
      },
      {
        level: "deprecation",
        message: "old API is deprecated; use new API instead",
      },
    ]);
    assert(captured.output()).equals(
      "[DEPRECATED] old API is deprecated; use new API instead\n"
        + "[DEPRECATED] old API is deprecated; use new API instead\n",
    );
  } finally {
    captured.restore();
  }
});

test.case("isolates build deprecations across asynchronous scopes",
  async assert => {
    const captured = capture({ color: false });
    try {
      const [first, second] = await Promise.all([
        logger.scope(async () => {
          logger.deprecate("legacy config", "primate/app");
          await Promise.resolve();
          const log = logger();
          log.deprecate("legacy request", "request.context");
          return log;
        }),
        logger.scope(async () => {
          await Promise.resolve();
          const log = logger();
          log.deprecate("old hook", "new hook");
          return log;
        }),
      ]);

      assert(first.deprecations.map(entry => entry.deprecated)).equals([
        "legacy config",
        "legacy request",
      ]);
      assert(second.deprecations.map(entry => entry.deprecated)).equals([
        "old hook",
      ]);

      const output = captured.output();
      first.deprecate("runtime call", "replacement");
      first.deprecate("runtime call", "replacement");
      assert(first.deprecations.map(entry => entry.deprecated)).equals([
        "legacy config",
        "legacy request",
      ]);
      assert(captured.output()).equals(output
        + "[DEPRECATED] runtime call is deprecated; use replacement instead\n"
        + "[DEPRECATED] runtime call is deprecated; use replacement instead\n");
    } finally {
      captured.restore();
    }
  });

test.case("uses orange only for color-enabled terminal output", assert => {
  const color = capture({ color: true });
  try {
    logger.deprecate("old API", "new API");
    assert(color.output()).includes("\x1b[38;2;255;165;0m");
  } finally {
    color.restore();
  }

  const no_color = capture({ color: true, no_color: true });
  try {
    logger.deprecate("old API", "new API");
    assert(no_color.output().includes("\x1b")).false();
  } finally {
    no_color.restore();
  }

  const redirected = capture({ color: false });
  try {
    logger.deprecate("old API", "new API");
    assert(redirected.output().includes("\x1b")).false();
  } finally {
    redirected.restore();
  }
});
