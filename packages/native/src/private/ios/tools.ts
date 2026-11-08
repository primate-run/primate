import error from "@rcompat/error";
import io from "@rcompat/io";
import type { ExitStatus } from "@rcompat/io";

export type Captured = ExitStatus & {
  stdout: string;
  stderr: string;
};

type Command = {
  bin: string;
  args: string[];
};

async function capture({ bin, args }: Command): Promise<Captured> {
  const child = io.spawn(bin, args, {
    stdio: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  });

  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.status,
  ]);

  return { ...status, stdout, stderr };
}

function failed(bin: string, args: string[], stderr: string) {
  return error.template`${[bin, ...args].join(" ")} failed: ${stderr.trim()}`;
}

const errors = error.coded({ failed });

async function run(bin: string, args: string[]) {
  const result = await capture({ bin, args });

  if (!result.success) {
    throw errors.failed(bin, args, result.stderr);
  }

  // tool output ends with a newline; every caller wants the value, not the
  // newline (`xcrun --show-sdk-path` in a compiler invocation, for instance)
  return result.stdout.trim();
}

const tools = {
  capture,
  run,
  simctl(args: string[]) {
    return run("xcrun", ["simctl", ...args]);
  },
  devicectl(args: string[]) {
    return run("xcrun", ["devicectl", ...args]);
  },
  codesign(args: string[]) {
    return run("codesign", args);
  },
  plutil(args: string[]) {
    return capture({ bin: "plutil", args });
  },
  security(args: string[]) {
    return capture({ bin: "security", args });
  },
};

export default tools;
