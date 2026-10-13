import type { FileRef } from "@rcompat/fs";
import io from "@rcompat/io";
import Webview from "@rcompat/webview";
import fs from "@rcompat/fs";
import is from "@rcompat/is";
import type { ExitStatus, ProcessSignal } from "@rcompat/io";

type Launch = {
  entry?: string;
  platform: string;
  target: string;
  url: string;
  debug: boolean;
  width: number;
  height: number;
  server: () => Promise<unknown>;
};

type WebviewProcess = {
  kill: (signal?: ProcessSignal) => void;
  status: Promise<ExitStatus>;
};

const CHILD_FLAG = "--native-child";

const timeout = () => is.nan(Number(process.env.NATIVE_TIMEOUT_MS)) ? 15000
  : Number(process.env.NATIVE_TIMEOUT_MS);

async function loopback(navigation: string): Promise<string | null> {
  const url = new URL(navigation);
  const path = url.pathname + url.search;
  const bases = [
    `http://localhost:${url.port}${path}`,
    `http://127.0.0.1:${url.port}${path}`,
  ];
  const deadline = Date.now() + timeout();

  while (Date.now() < deadline) {
    for (const base of bases) {
      try {
        await fetch(base, { signal: AbortSignal.timeout(1000) });

        return base;
      } catch { /* not up yet, or wrong loopback spelling */ }
    }

    await new Promise(resolve => setTimeout(resolve, 200));
  }

  return null;
}

async function webview_child(init: Launch) {
  console.log("[native] webview process starting");

  const url = new URL(process.env.NATIVE_URL ?? init.url);
  const navigation = await loopback(url.href);

  console.log(`[native] server up: ${is.string(navigation)}`);

  if (!is.string(navigation)) {
    console.error(`[native] server unreachable at ${url.href}, quitting`);
    process.exit(1);
  }

  const webview = new Webview({ platform: init.platform, debug: init.debug });
  webview.size = { width: init.width, height: init.height, hint: 0 };

  webview.navigate(navigation);

  console.log("[native] navigating to " + navigation);
  webview.run();

  console.log("[native] window closed");
  process.exit(0);
}

function distribution_root(entry: FileRef, embedded: boolean): FileRef {
  const exe = fs.ref(process.execPath);

  return embedded ? exe.directory : entry.directory;
}

function effective_server_url(init: Launch): URL {
  const url = new URL(init.url);

  if (is.defined(process.env.PORT)) {
    url.port = process.env.PORT;
  }

  process.env.PORT ??= url.port;

  return url;
}

function webview_arguments(entry: FileRef, embedded: boolean): string[] {
  return embedded ? [CHILD_FLAG] : ["run", entry.path, CHILD_FLAG];
}

function spawn_webview_child(argv: string[], navigation_url: string) {
  const exe = fs.ref(process.execPath);

  return io.spawn(exe.path, argv, {
    stdio: { stdin: "ignore", stdout: "inherit", stderr: "inherit" },
    env: { ...process.env, NATIVE_URL: navigation_url },
  });
}

function exit_with_webview(child: WebviewProcess) {
  let shutdown = false;

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      shutdown = true;
      child.kill("SIGTERM");
    });
  }

  void child.status.then(
    ({ code, signal }) => {
      if (code === 0 && is.null(signal) || shutdown) {
        process.exit(0);
      }

      console.error(`[native] webview process ended with ${
        signal ?? "code " + code}`);
      process.exit(code ?? 1);
    },
    error => {
      console.error(`[native] webview process failed to spawn: ${error}`);
      process.exit(1);
    },
  );
}

async function webview_parent(init: Launch, entry: FileRef) {
  const embedded = entry.path.startsWith("/$bunfs/");

  process.chdir(distribution_root(entry, embedded).path);

  const server_url = effective_server_url(init);
  const child = spawn_webview_child(
    webview_arguments(entry, embedded), server_url.href);

  exit_with_webview(child);

  await init.server();
}

export default function launch(init: Launch) {
  if (is.nullish(init.entry)) {
    throw new Error("[native] launcher entry undefined, it must run on Bun");
  }

  const entry = fs.resolve(init.entry);

  return process.argv.includes(CHILD_FLAG) ?
    webview_child(init) : webview_parent(init, entry);
}