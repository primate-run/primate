import test from "@rcompat/test";
import fs from "@rcompat/fs";
import io from "@rcompat/io";
import type { ChildProcess, ExitStatus } from "@rcompat/io";
import tooling from "#tooling";
import type { Client } from "#tooling";

const encoder = new TextEncoder();

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(promiseResolve => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

async function turn() {
  await new Promise(resolve => setTimeout(resolve, 0));
}

function tooling_client(compile: Client["compile"], close = async () => {}) {
  return { close, compile };
}

test.case("exchanges Tooling protocol messages and closes", async assert => {
  const output = new TransformStream<Uint8Array, Uint8Array>();
  const outputWriter = output.writable.getWriter();
  const status = deferred<ExitStatus>();
  const writes: string[] = [];
  let killed = false;
  const input = new WritableStream<Uint8Array>({
    async write(chunk) {
      const line = new TextDecoder().decode(chunk).trim();
      writes.push(line);
      if (line === "CLOSE") {
        await outputWriter.close();
        status.resolve({
          code: 0,
          signal: null,
          success: true,
          timedOut: false,
        });
      }
    },
  });
  const child = {
    kill() {
      killed = true;
    },
    pid: 1,
    status: status.promise,
    stderr: new ReadableStream<Uint8Array>({ start(controller) {
      controller.close();
    } }),
    stdin: input,
    stdout: output.readable,
  } as ChildProcess<"pipe">;
  const client = tooling.protocol(child, Promise.resolve(""));
  const compilation = client.compile("compileDevelopment");
  await outputWriter.write(encoder.encode("READY\t1\t9.2.1\n"));
  await turn();
  const [operation, id, task] = writes[0].split("\t");
  assert(operation).equals("BUILD");
  assert(new TextDecoder().decode(Uint8Array.fromBase64(task)))
    .equals("compileDevelopment");
  await outputWriter.write(encoder.encode(
    `RESULT\t${id}\t0\t${encoder.encode("success").toBase64()}\n`,
  ));
  assert(await compilation).equals({ code: 0, output: "success" });
  await client.close();
  assert(writes.at(-1)).equals("CLOSE");
  assert(killed).false();
});

test.case("rejects malformed Tooling responses", async assert => {
  const output = new TransformStream<Uint8Array, Uint8Array>();
  const outputWriter = output.writable.getWriter();
  const status = deferred<ExitStatus>();
  const child = {
    kill() {},
    pid: 1,
    status: status.promise,
    stderr: new ReadableStream<Uint8Array>(),
    stdin: new WritableStream<Uint8Array>(),
    stdout: output.readable,
  } as ChildProcess<"pipe">;
  const protocol = tooling.protocol(child, Promise.resolve(""));
  await outputWriter.write(encoder.encode("READY\t1\t9.2.1\n"));
  const compilation = protocol.compile("compileDevelopment");
  const rejection = assert(async () => compilation)
    .throws("invalid Kotlin Tooling response: MALFORMED");
  await turn();
  await outputWriter.write(encoder.encode("MALFORMED\n"));
  await rejection;
});

test.case("rejects invalid result payload", async assert => {
  const output = new TransformStream<Uint8Array, Uint8Array>();
  const writer = output.writable.getWriter();
  const child = {
    kill() {},
    pid: 1,
    status: new Promise<ExitStatus>(() => {}),
    stderr: new ReadableStream<Uint8Array>(),
    stdin: new WritableStream<Uint8Array>(),
    stdout: output.readable,
  } as ChildProcess<"pipe">;
  const protocol = tooling.protocol(child, Promise.resolve(""));
  await writer.write(encoder.encode("READY\t1\t9.2.1\n"));
  const compilation = protocol.compile("compileDevelopment");
  const rejection = assert(async () => compilation).throws(SyntaxError);
  await turn();
  await writer.write(encoder.encode("RESULT\t1\t0\t!\n"));
  await rejection;
});

test.case("latches idle protocol failure for future builds", async assert => {
  const output = new TransformStream<Uint8Array, Uint8Array>();
  const writer = output.writable.getWriter();
  const child = {
    kill() {},
    pid: 1,
    status: new Promise<ExitStatus>(() => {}),
    stderr: new ReadableStream<Uint8Array>(),
    stdin: new WritableStream<Uint8Array>(),
    stdout: output.readable,
  } as ChildProcess<"pipe">;
  const protocol = tooling.protocol(child, Promise.resolve(""));
  await writer.write(encoder.encode("READY\t1\t9.2.1\nMALFORMED\n"));
  await turn();
  await assert(async () => protocol.compile("compileDevelopment"))
    .throws("invalid Kotlin Tooling response: MALFORMED");
});

test.case("preserves an empty result payload", async assert => {
  const output = new TransformStream<Uint8Array, Uint8Array>();
  const writer = output.writable.getWriter();
  const child = {
    kill() {},
    pid: 1,
    status: new Promise<ExitStatus>(() => {}),
    stderr: new ReadableStream<Uint8Array>(),
    stdin: new WritableStream<Uint8Array>(),
    stdout: output.readable,
  } as ChildProcess<"pipe">;
  const protocol = tooling.protocol(child, Promise.resolve(""));
  await writer.write(encoder.encode("READY\t1\t9.2.1\n"));
  const compilation = protocol.compile("compileDevelopment");
  await turn();
  await writer.write(encoder.encode("RESULT\t1\t0\t\n"));
  assert(await compilation).equals({ code: 0, output: "" });
});

test.case("rejects duplicate handshake and invalid status", async assert => {
  for (const frame of ["READY\t1\t9.2.1", "RESULT\t1\tinvalid\t"]) {
    const output = new TransformStream<Uint8Array, Uint8Array>();
    const writer = output.writable.getWriter();
    const child = {
      kill() {},
      pid: 1,
      status: new Promise<ExitStatus>(() => {}),
      stderr: new ReadableStream<Uint8Array>(),
      stdin: new WritableStream<Uint8Array>(),
      stdout: output.readable,
    } as ChildProcess<"pipe">;
    const protocol = tooling.protocol(child, Promise.resolve(""));
    await writer.write(encoder.encode("READY\t1\t9.2.1\n"));
    const compilation = protocol.compile("compileDevelopment");
    const rejection = assert(async () => compilation)
      .throws(`invalid Kotlin Tooling response: ${frame}`);
    await turn();
    await writer.write(encoder.encode(`${frame}\n`));
    await rejection;
  }
});

test.case("bounds shutdown of an unresponsive helper", async assert => {
  const signals: string[] = [];
  const child = {
    kill(signal: string) {
      signals.push(signal);
    },
    pid: 1,
    status: new Promise<ExitStatus>(() => {}),
    stderr: new ReadableStream<Uint8Array>(),
    stdin: new WritableStream<Uint8Array>({
      write() {
        return new Promise<void>(() => {});
      },
    }),
    stdout: new ReadableStream<Uint8Array>(),
  } as ChildProcess<"pipe">;
  const protocol = tooling.protocol(child, Promise.resolve(""), {
    grace: 5,
    kill: 5,
    terminate: 5,
  });
  await assert(async () => protocol.close())
    .throws("Kotlin Tooling helper did not exit after SIGKILL");
  assert(signals).equals(["SIGTERM", "SIGKILL"]);
});

test.case("closes owned Tooling client before normal exit", async assert => {
  const directory = fs.ref(import.meta.dirname);
  const suffix = crypto.randomUUID();
  const fixture = directory.join(`tooling-owned-${suffix}.ts`);
  const marker = directory.join(`tooling-owned-${suffix}.txt`);
  await fixture.write(`import tooling from "#tooling";
import fs from "@rcompat/fs";

tooling.owned({
  async close() {
    await new Promise(resolve => setTimeout(resolve, 10));
    await fs.ref("${marker.path}").write("closed");
  },
  async compile() {
    return { code: 0, output: "" };
  },
});
`);
  try {
    const result = await io.run(
      `node --conditions=@primate/source ${fixture.path}`,
    );
    assert(result.success).true();
    assert((await marker.text()).trim()).equals("closed");
  } finally {
    if (await fixture.exists()) await fixture.remove();
    if (await marker.exists()) await marker.remove();
  }
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  test.case(`cancels wrapper discovery on ${signal}`, async assert => {
    const directory = fs.ref(import.meta.dirname);
    const root = directory.join(`tooling-discovery-${crypto.randomUUID()}`);
    const wrapper = root.join("gradlew");
    const marker = root.join("started");
    const fixture = root.join("probe.ts");
    let child: ReturnType<typeof io.spawn> | undefined;
    await root.createDirectory();
    await wrapper.write(`#!/bin/sh
touch "${marker.path}"
exec sleep 30
`);
    await fixture.write(`import tooling from "#tooling";

const client = tooling.owned(tooling.create({ root: "${root.path}" }));
void client.compile("compileDevelopment").catch(() => undefined);
`);
    try {
      const chmod = await io.run(`chmod +x ${wrapper.path}`);
      assert(chmod.success).true();
      child = io.spawn("node", [
        "--conditions=@primate/source",
        fixture.path,
      ]);
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await marker.exists()) break;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert(await marker.exists()).true();
      child.kill(signal);
      const status = await Promise.race([
        child.status,
        new Promise<never>((_, reject) => setTimeout(() =>
          reject(new Error(`${signal} discovery shutdown timed out`)), 5_000)),
      ]);
      assert(status.signal).equals(signal);
    } finally {
      child?.kill("SIGKILL");
      await root.remove({ recursive: true });
    }
  });
}

test.case("signal shutdown seals wrapper refresh ownership", async assert => {
  const directory = fs.ref(import.meta.dirname);
  const root = directory.join(`tooling-refresh-signal-${crypto.randomUUID()}`);
  const properties = root.join("gradle", "wrapper",
    "gradle-wrapper.properties");
  const fixture = root.join("probe.ts");
  const ready = root.join("ready");
  const closeEntered = root.join("close-entered");
  const release = root.join("release");
  const trigger = root.join("trigger");
  const result = root.join("result");
  let child: ReturnType<typeof io.spawn> | undefined;
  await properties.directory.createDirectory();
  await properties.write("distribution=one\n");
  await fixture.write(`import tooling from "#tooling";
import fs from "@rcompat/fs";

const root = fs.ref("${root.path}");
let starts = 0;
const client = tooling.owned(tooling.refreshing({
  root: root.path,
  task: "compileDevelopment",
}, () => {
  const id = ++starts;
  return {
    async close() {
      await root.join("close-entered").write("entered");
      while (!await root.join("release").exists()) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    },
    async compile() {
      return { code: 0, output: String(id) };
    },
  };
}));

await client.compile("compileDevelopment");
await root.join("ready").write("ready");
while (!await root.join("trigger").exists()) {
  await new Promise(resolve => setTimeout(resolve, 10));
}
try {
  const compiled = await client.compile("compileDevelopment");
  const observed = ` + "`resolved:${starts}:${compiled.output}`" + `;
  await root.join("result").write(observed);
} catch (error) {
  const observed = ` + "`rejected:${starts}:${String(error)}`" + `;
  await root.join("result").write(observed);
}
`);
  async function wait_for(file: typeof ready) {
    for (let attempt = 0; attempt < 250; attempt++) {
      if (await file.exists()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error(`timed out waiting for ${file.name}`);
  }
  try {
    child = io.spawn("node", [
      "--conditions=@primate/source",
      fixture.path,
    ]);
    await wait_for(ready);
    child.kill("SIGTERM");
    await wait_for(closeEntered);
    await properties.write("distribution=two\n");
    await trigger.write("compile");
    await wait_for(result);
    const observed = (await result.text()).trim();
    assert(observed.startsWith("rejected:1:Error: Kotlin Tooling client is "
      + "closing")).true();
    await release.write("release");
    const status = await Promise.race([
      child.status,
      new Promise<never>((_, reject) => setTimeout(() =>
        reject(new Error("refresh signal shutdown timed out")), 5_000)),
    ]);
    assert(status.signal).equals("SIGTERM");
  } finally {
    child?.kill("SIGKILL");
    await root.remove({ recursive: true });
  }
});

test.case("reports local wrapper discovery failure", async assert => {
  const root = fs.ref(import.meta.dirname)
    .join(`tooling-discovery-failure-${crypto.randomUUID()}`);
  const wrapper = root.join("gradlew");
  await root.createDirectory();
  await wrapper.write("#!/bin/sh\necho discovery-failed >&2\nexit 7\n");
  try {
    const chmod = await io.run(`chmod +x ${wrapper.path}`);
    assert(chmod.success).true();
    const client = tooling.starting({ root: root.path });
    await assert(async () => client.compile("compileDevelopment"))
      .throws("Kotlin Tooling discovery failed\ndiscovery-failed\n");
    await client.close();
  } finally {
    await root.remove({ recursive: true });
  }
});

test.case("reports helper startup failure", async assert => {
  const output = new TransformStream<Uint8Array, Uint8Array>();
  const status = deferred<ExitStatus>();
  const child = {
    kill() {},
    pid: 1,
    status: status.promise,
    stderr: new ReadableStream<Uint8Array>(),
    stdin: new WritableStream<Uint8Array>(),
    stdout: output.readable,
  } as ChildProcess<"pipe">;
  const protocol = tooling.protocol(child, Promise.resolve(""));
  const rejection = assert(async () => protocol.compile("compileDevelopment"))
    .throws("Kotlin Tooling helper closed its output");
  await output.writable.getWriter().close();
  await rejection;
});

test.case("restarts once after a helper failure", async assert => {
  let starts = 0;
  let closes = 0;
  const clients = [
    tooling_client(async () => {
      throw new Error("provider stopped");
    }, async () => {
      closes++;
    }),
    tooling_client(async () => ({ code: 0, output: "recovered" })),
  ];
  const managed = tooling.managed(async () => clients[starts++]);

  assert(await managed.compile("compileDevelopment"))
    .equals({ code: 0, output: "recovered" });
  assert(starts).equals(2);
  assert(closes).equals(1);
});

test.case("does not hide exhausted helper retries", async assert => {
  let starts = 0;
  const clients = [
    tooling_client(async () => {
      throw new Error("first failure");
    }),
    tooling_client(async () => {
      throw new Error("second failure");
    }),
  ];
  const managed = tooling.managed(async () => clients[starts++]);

  await assert(async () => managed.compile("compileDevelopment"))
    .throws("second failure");
  assert(starts).equals(2);
});

for (const failure of ["throw", "status"] as const) {
  test.case(`close owns ${failure} retry race`, async assert => {
    const closeEntered = deferred<void>();
    const closeRelease = deferred<void>();
    let starts = 0;
    let replacementClosed = false;
    const managed = tooling.managed(async () => {
      starts++;
      if (starts === 1) {
        return tooling_client(async () => {
          if (failure === "throw") throw new Error("transport failed");
          return { code: 2, output: "provider failed" };
        }, async () => {
          closeEntered.resolve();
          await closeRelease.promise;
        });
      }
      return tooling_client(async () => ({
        code: 0,
        output: "replacement build",
      }), async () => {
        replacementClosed = true;
      });
    });
    const compilation = managed.compile("compileDevelopment");
    const rejection = assert(async () => compilation)
      .throws("Kotlin Tooling client closed during compilation");
    await closeEntered.promise;
    const closing = managed.close();
    closeRelease.resolve();
    await closing;
    await rejection;
    assert(starts).equals(1);
    assert(replacementClosed).false();
  });
}

test.case("reports repeated Tooling infrastructure failures", async assert => {
  let starts = 0;
  const clients = [
    tooling_client(async () => ({ code: 2, output: "first" })),
    tooling_client(async () => ({ code: 2, output: "second" })),
  ];
  const managed = tooling.managed(async () => clients[starts++]);

  assert(await managed.compile("compileDevelopment")).equals({
    code: 1,
    output: "Kotlin Tooling infrastructure failed twice\nsecond",
  });
  assert(starts).equals(2);
});

test.case("selects Tooling only for supported development builds", assert => {
  assert(tooling.selected({
    customized: false,
    development: true,
    enabled: true,
  })).true();
  assert(tooling.selected({
    customized: false,
    development: false,
    enabled: true,
  })).false();
  assert(tooling.selected({
    customized: true,
    development: true,
    enabled: true,
  })).false();
  assert(tooling.selected({
    customized: true,
    development: true,
    enabled: true,
    launcher: "compatible-tooling-launcher",
  })).true();
  assert(tooling.selected({
    customized: false,
    development: true,
    enabled: false,
  })).false();
});

test.case("refreshes Tooling after wrapper identity changes", async assert => {
  const root = fs.ref(import.meta.dirname)
    .join(`tooling-identity-${crypto.randomUUID()}`);
  const properties = root.join("gradle", "wrapper",
    "gradle-wrapper.properties");
  let starts = 0;
  let closes = 0;
  await properties.directory.createDirectory();
  await properties.write("distributionUrl=gradle-one\n");
  const refreshing = tooling.refreshing({
    root: root.path,
    task: "compileDevelopment",
  }, () => {
    const selected = ++starts;
    return tooling_client(async () => ({
      code: 0,
      output: `gradle-${selected}`,
    }), async () => {
      closes++;
    });
  });
  try {
    assert(await refreshing.compile("compileDevelopment"))
      .equals({ code: 0, output: "gradle-1" });
    await properties.write("distributionUrl=gradle-two\n");
    assert(await refreshing.compile("compileDevelopment"))
      .equals({ code: 0, output: "gradle-2" });
    assert(starts).equals(2);
    assert(closes).equals(1);
  } finally {
    await refreshing.close();
    await root.remove({ recursive: true });
  }
});

test.case("discovers wrapper Gradle and Java installations", async assert => {
  const root = fs.ref(import.meta.dirname)
    .join(`tooling-local-${crypto.randomUUID()}`);
  const wrapper = root.join("gradlew");
  const java = root.join("jdk", "bin", "java");
  const gradle = root.join("gradle");
  await java.directory.createDirectory();
  await gradle.createDirectory();
  await wrapper.write(`#!/bin/sh
printf 'PRIMATE_GRADLE_HOME=${gradle.path}\\n'
printf 'PRIMATE_JAVA_HOME=${root.join("jdk").path}\\n'
`);
  await java.write(`#!/bin/sh
if [ "$5" != "${gradle.path}" ] || [ "$6" != "watch-parent" ]; then
  exit 9
fi
printf 'READY\\t1\\tfake\\n'
while IFS= read -r line; do
  case "$line" in
    BUILD*) printf 'RESULT\\t1\\t0\\tbG9jYWw=\\n' ;;
    CLOSE*) exit 0 ;;
  esac
done
`);
  try {
    const chmod = await io.run(`chmod +x ${wrapper.path} ${java.path}`);
    assert(chmod.success).true();
    const child = await tooling.local(root.path);
    const local = tooling.protocol(child, Promise.resolve(""));
    assert(await local.compile("compileDevelopment"))
      .equals({ code: 0, output: "local" });
    await local.close();
  } finally {
    await root.remove({ recursive: true });
  }
});

test.case("rediscovers a changed wrapper distribution", async assert => {
  const root = fs.ref(import.meta.dirname)
    .join(`tooling-rediscovery-${crypto.randomUUID()}`);
  const properties = root.join("gradle", "wrapper",
    "gradle-wrapper.properties");
  const wrapper = root.join("gradlew");
  const java = root.join("jdk", "bin", "java");
  await java.directory.createDirectory();
  await properties.directory.createDirectory();
  await root.join("gradle-one").createDirectory();
  await root.join("gradle-two").createDirectory();
  await properties.write("distribution=gradle-one\n");
  await wrapper.write(`#!/bin/sh
distribution="$(cut -d= -f2 gradle/wrapper/gradle-wrapper.properties)"
printf 'PRIMATE_GRADLE_HOME=${root.path}/%s\\n' "$distribution"
printf 'PRIMATE_JAVA_HOME=${root.join("jdk").path}\\n'
`);
  await java.write(`#!/bin/sh
printf 'READY\\t1\\tfake\\n'
while IFS= read -r line; do
  case "$line" in
    BUILD*)
      encoded="$(printf '%s' "$5" | base64 | tr -d '\\n')"
      printf 'RESULT\\t1\\t0\\t%s\\n' "$encoded"
      ;;
    CLOSE*) exit 0 ;;
  esac
done
`);
  try {
    const chmod = await io.run(`chmod +x ${wrapper.path} ${java.path}`);
    assert(chmod.success).true();
    const refreshing = tooling.refreshing({
      root: root.path,
      task: "compileDevelopment",
    }, () => tooling.managed(async () => {
      const child = await tooling.local(root.path);
      return tooling.protocol(child, Promise.resolve(""));
    }));
    assert(await refreshing.compile("compileDevelopment"))
      .equals({ code: 0, output: root.join("gradle-one").path });
    await properties.write("distribution=gradle-two\n");
    assert(await refreshing.compile("compileDevelopment"))
      .equals({ code: 0, output: root.join("gradle-two").path });
    await refreshing.close();
  } finally {
    await root.remove({ recursive: true });
  }
});
