import env from "@rcompat/env";
import fs from "@rcompat/fs";
import io from "@rcompat/io";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import type { ChildProcess } from "@rcompat/io";

type Result = {
  code: number;
  output: string;
};

type StartOptions = {
  launcher?: string;
  root: string;
};

type SelectionOptions = {
  customized: boolean;
  development: boolean;
  enabled: boolean;
  launcher?: string;
};

type ShutdownOptions = {
  grace: number;
  kill: number;
  terminate: number;
};

type IdentityOptions = {
  launcher?: string;
  root: string;
  task: string;
};

type Client = {
  close(): Promise<void>;
  compile(task: string): Promise<Result>;
};

type Deferred<T> = {
  promise: Promise<T>;
  reject(error: unknown): void;
  resolve(value: T): void;
};

type PipeProcess = ChildProcess<"pipe">;

type StartupOwner = {
  child?: PipeProcess;
  closing: boolean;
};

const resources = fs.ref(import.meta.dirname).join("tooling");
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const shutdown_default = { grace: 5_000, kill: 1_000, terminate: 1_000 };
const shutdown_startup = { grace: 0, kill: 1_000, terminate: 1_000 };

function deferred<T>(): Deferred<T> {
  let reject!: (error: unknown) => void;
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    reject = promiseReject;
    resolve = promiseResolve;
  });
  return { promise, reject, resolve };
}

async function with_timeout<T>(promise: Promise<T>, milliseconds: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() =>
          reject(new Error("Kotlin Tooling helper startup timed out")),
        milliseconds);
      }),
    ]);
  } finally {
    if (is.defined(timer)) clearTimeout(timer);
  }
}

async function text(stream: ReadableStream<Uint8Array>) {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  let read = await reader.read();
  while (!read.done) {
    chunks.push(read.value);
    read = await reader.read();
  }
  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return decoder.decode(bytes);
}

async function wait_for_exit(child: PipeProcess, milliseconds: number) {
  return Promise.race([
    child.status.then(() => true, () => true),
    new Promise<false>(resolve => setTimeout(() => resolve(false),
      milliseconds)),
  ]);
}

function kill(child: PipeProcess, signal: "SIGKILL" | "SIGTERM") {
  try {
    child.kill(signal);
  } catch { /* The child already exited. */ }
}

async function terminate(
  child: PipeProcess,
  shutdown: ShutdownOptions = shutdown_default,
  name = "process",
) {
  if (await wait_for_exit(child, shutdown.grace)) return;
  kill(child, "SIGTERM");
  if (await wait_for_exit(child, shutdown.terminate)) return;
  kill(child, "SIGKILL");
  if (!await wait_for_exit(child, shutdown.kill)) {
    throw new Error(`Kotlin Tooling ${name} did not exit after SIGKILL`);
  }
}

function assert_starting(owner: StartupOwner) {
  if (owner.closing) throw new Error("Kotlin Tooling startup was cancelled");
}

function spawn_owned(
  executable: string,
  args: string[],
  cwd: string,
  owner: StartupOwner,
) {
  assert_starting(owner);
  const child = io.spawn(executable, args, { cwd });
  owner.child = child;
  return child;
}

async function run(
  executable: string,
  args: string[],
  cwd: string,
  owner: StartupOwner,
) {
  const child = spawn_owned(executable, args, cwd, owner);
  let stdout: string;
  let stderr: string;
  let status: Awaited<typeof child.status>;
  try {
    [stdout, stderr, status] = await Promise.all([
      text(child.stdout),
      text(child.stderr),
      child.status,
    ]);
  } finally {
    if (owner.child === child) owner.child = undefined;
  }
  assert_starting(owner);
  if (!status.success) {
    const diagnostics = stderr === "" ? stdout : stderr;
    throw new Error(`Kotlin Tooling discovery failed\n${diagnostics}`);
  }
  return stdout;
}

function discovery_value(output: string, name: string) {
  const prefix = `PRIMATE_${name}=`;
  const line = output.split("\n").find(candidate =>
    candidate.startsWith(prefix));
  if (is.undefined(line)) {
    throw new Error(`Kotlin Tooling discovery did not report ${name}`);
  }
  return line.slice(prefix.length).trim();
}

async function local(root: string, owner: StartupOwner = { closing: false }) {
  const directory = fs.ref(root);
  const unix = directory.join("gradlew");
  const windows = directory.join("gradlew.bat");
  const wrapper = await unix.exists() ? unix : windows;
  if (!await wrapper.exists()) {
    throw new Error("Kotlin Tooling requires an application Gradle wrapper");
  }
  const info = resources.join("tooling-info.gradle");
  const output = await run(wrapper.path, [
    "-q",
    "-I",
    info.path,
    "primateKotlinToolingInfo",
  ], root, owner);
  const gradleHome = discovery_value(output, "GRADLE_HOME");
  const javaHome = fs.ref(discovery_value(output, "JAVA_HOME"));
  const unixJava = javaHome.join("bin", "java");
  const java = await unixJava.exists()
    ? unixJava
    : javaHome.join("bin", "java.exe");
  return spawn_owned(java.path, [
    "--class-path",
    fs.ref(gradleHome).join("lib", "*").path,
    resources.join("ToolingHelper.java").path,
    root,
    gradleHome,
    "watch-parent",
  ], root, owner);
}

async function identity(options: IdentityOptions) {
  const root = fs.ref(options.root);
  const paths = [
    "gradlew",
    "gradlew.bat",
    "gradle/wrapper/gradle-wrapper.properties",
    "gradle/gradle-daemon-jvm.properties",
    ".java-version",
    ".sdkmanrc",
  ].map(path => root.join(path));
  if (is.defined(options.launcher)) {
    paths.push(root.join(options.launcher));
  }
  const values = await Promise.all(paths.map(async file =>
    `${file.path}\n${await file.exists() ? await file.text() : "<missing>"}`));
  return [
    options.task,
    options.launcher ?? "<local>",
    env.try("JAVA_HOME") ?? "<no JAVA_HOME>",
    env.try("JDK_HOME") ?? "<no JDK_HOME>",
    ...values,
  ].join("\n");
}

function refreshing(options: IdentityOptions, factory: () => Client): Client {
  let client = factory();
  let current: string | undefined;
  let closing: Promise<void> | undefined;

  return {
    async close() {
      closing ??= client.close();
      await closing;
    },
    async compile(task) {
      if (is.defined(closing)) {
        throw new Error("Kotlin Tooling client is closing");
      }
      const next = await identity(options);
      if (is.defined(closing)) {
        throw new Error("Kotlin Tooling client is closing");
      }
      if (is.defined(current) && current !== next) {
        await client.close();
        if (is.defined(closing)) {
          throw new Error("Kotlin Tooling client is closing");
        }
        client = factory();
      }
      current = next;
      return client.compile(task);
    },
  };
}

async function spawned(options: StartOptions, owner: StartupOwner) {
  if (is.undefined(options.launcher)) return local(options.root, owner);
  return spawn_owned(options.launcher, [
    resources.join("ToolingHelper.java").path,
    options.root,
  ], options.root, owner);
}

function protocol(
  child: ChildProcess<"pipe">,
  diagnostics: Promise<string>,
  shutdown: ShutdownOptions = { grace: 5_000, kill: 1_000, terminate: 1_000 },
): Client {
  const ready = deferred<void>();
  let request: Deferred<Result> | undefined;
  let activeId: string | undefined;
  let requestId = 0;
  let failure: Error | undefined;
  let handshake = false;
  let closing = false;
  let outputReader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const writer = child.stdin.getWriter();

  function failed(error: unknown) {
    if (is.defined(failure)) return;
    failure = is.error(error) ? error : new Error(String(error));
    ready.reject(failure);
    request?.reject(failure);
  }

  async function send(line: string) {
    await writer.write(encoder.encode(`${line}\n`));
  }

  async function consume() {
    const reader = child.stdout.getReader();
    outputReader = reader;
    let pending = "";
    let read = await reader.read();
    while (!read.done) {
      pending += decoder.decode(read.value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const encodedLine of lines) {
        const line = encodedLine.endsWith("\r")
          ? encodedLine.slice(0, -1)
          : encodedLine;
        const fields = line.split("\t");
        if (fields[0] === "READY") {
          if (handshake || fields.length !== 3 || fields[1] !== "1"
            || fields[2] === "") {
            throw new Error(`invalid Kotlin Tooling response: ${line}`);
          }
          handshake = true;
          ready.resolve();
          continue;
        }
        if (fields[0] === "RESULT") {
          if (!handshake || fields.length !== 4
            || !/^[0-3]$/.test(fields[2]) || !is.defined(request)
            || fields[1] !== activeId) {
            throw new Error(`invalid Kotlin Tooling response: ${line}`);
          }
          const code = Number(fields[2]);
          const output = decoder.decode(Uint8Array.fromBase64(fields[3]));
          const current = request;
          request = undefined;
          activeId = undefined;
          current.resolve({ code, output });
          continue;
        }
        throw new Error(`invalid Kotlin Tooling response: ${line}`);
      }
      read = await reader.read();
    }
    if (!closing) throw new Error("Kotlin Tooling helper closed its output");
  }

  void consume().catch(failed);
  void child.status.then(async status => {
    if (!status.success) {
      const output = await diagnostics;
      failed(new Error(`Kotlin Tooling helper exited\n${output}`));
    }
  }, failed);

  return {
    async close() {
      closing = true;
      try {
        void (async () => {
          await send("CLOSE");
          await writer.close();
        })().catch(() => undefined);
        await terminate(child, shutdown, "helper");
      } finally {
        void outputReader?.cancel().catch(() => undefined);
      }
    },
    async compile(task) {
      if (is.defined(failure)) throw failure;
      await with_timeout(ready.promise, 60_000);
      if (is.defined(failure)) throw failure;
      if (is.defined(request)) {
        throw new Error("Kotlin Tooling received overlapping builds");
      }
      request = deferred<Result>();
      const id = String(++requestId);
      activeId = id;
      await send(`BUILD\t${id}\t${encoder.encode(task).toBase64()}`);
      return request.promise;
    },
  };
}

function starting(options: StartOptions): Client {
  const owner: StartupOwner = { closing: false };
  let closing: Promise<void> | undefined;
  const started = (async () => {
    const child = await spawned(options, owner);
    assert_starting(owner);
    const client = protocol(child, text(child.stderr));
    if (owner.child === child) owner.child = undefined;
    return client;
  })();
  void started.catch(() => undefined);

  async function close() {
    owner.closing = true;
    closing ??= (async () => {
      const startup = owner.child;
      if (is.defined(startup)) {
        await terminate(startup, shutdown_startup, "startup process");
        return;
      }
      let client: Client;
      try {
        client = await started;
      } catch (error) {
        if (!owner.closing) throw error;
        return;
      }
      await client.close();
    })();
    return closing;
  }

  return {
    close,
    async compile(task) {
      if (owner.closing) {
        throw new Error("Kotlin Tooling startup was cancelled");
      }
      const client = await started;
      assert_starting(owner);
      return client.compile(task);
    },
  };
}

function managed(start: () => Promise<Client>) {
  let client: Promise<Client> | undefined;
  let closing: Promise<void> | undefined;
  const attempts = new Set<Promise<Client>>();
  const closes = new Map<Promise<Client>, Promise<void>>();

  function begin() {
    if (is.defined(closing)) {
      throw new Error("Kotlin Tooling client is closing");
    }
    const attempt = start();
    attempts.add(attempt);
    return attempt;
  }

  function close_attempt(attempt: Promise<Client>) {
    let closePromise = closes.get(attempt);
    if (is.undefined(closePromise)) {
      closePromise = (async () => {
        let started: Client;
        try {
          started = await attempt;
        } catch {
          return;
        }
        await started.close();
      })();
      closes.set(attempt, closePromise);
    }
    return closePromise;
  }

  async function replacement(attempt: Promise<Client>, task: string) {
    await close_attempt(attempt);
    if (is.defined(closing)) {
      throw new Error("Kotlin Tooling client closed during compilation");
    }
    const next = begin();
    client = next;
    const replacementClient = await next;
    if (is.defined(closing)) {
      await close_attempt(next);
      throw new Error("Kotlin Tooling client closed during compilation");
    }
    const result = await replacementClient.compile(task);
    if (is.defined(closing)) {
      await close_attempt(next);
      throw new Error("Kotlin Tooling client closed during compilation");
    }
    return result;
  }

  async function compile(task: string) {
    if (is.defined(closing)) {
      throw new Error("Kotlin Tooling client is closing");
    }
    client ??= begin();
    const attempt = client;
    let result: Result;
    try {
      const active = await attempt;
      if (is.defined(closing)) {
        await close_attempt(attempt);
        throw new Error("Kotlin Tooling client closed during compilation");
      }
      result = await active.compile(task);
      if (is.defined(closing)) {
        await close_attempt(attempt);
        throw new Error("Kotlin Tooling client closed during compilation");
      }
    } catch {
      if (is.defined(closing)) {
        throw new Error("Kotlin Tooling client closed during compilation");
      }
      return replacement(attempt, task);
    }
    if (result.code !== 2) return result;
    result = await replacement(attempt, task);
    if (result.code === 2) {
      return {
        code: 1,
        output: `Kotlin Tooling infrastructure failed twice\n${result.output}`,
      };
    }
    return result;
  }

  async function close() {
    closing ??= (async () => {
      const results = await Promise.allSettled(
        [...attempts].map(close_attempt),
      );
      client = undefined;
      const failure = results.find(result => result.status === "rejected");
      if (is.defined(failure)) throw failure.reason;
    })();
    return closing;
  }

  return { close, compile };
}

function owned(client: Client): Client {
  let removed = false;

  function remove() {
    if (removed) return;
    removed = true;
    for (const unsubscribe of subscriptions) unsubscribe();
  }

  function shutdownSignal(signal: "hangup" | "interrupt" | "terminate") {
    remove();
    void client.close().finally(() => runtime[signal]());
  }

  async function beforeExit() {
    remove();
    await client.close();
  }

  const subscriptions = [
    runtime.on.hangup(() => shutdownSignal("hangup")),
    runtime.on.interrupt(() => shutdownSignal("interrupt")),
    runtime.on.terminate(() => shutdownSignal("terminate")),
    runtime.before.exit(beforeExit),
  ];

  return {
    async close() {
      remove();
      await client.close();
    },
    compile: client.compile,
  };
}

function create(options: StartOptions) {
  return managed(async () => starting(options));
}

function selected(options: SelectionOptions) {
  return options.development && options.enabled
    && (is.defined(options.launcher) || !options.customized);
}

const tooling = {
  create,
  identity,
  local,
  managed,
  owned,
  protocol,
  refreshing,
  selected,
  starting,
};

export type {
  Client,
  IdentityOptions,
  Result,
  SelectionOptions,
  ShutdownOptions,
  StartOptions,
};
export default tooling;
