import launcher from "#launcher";
import io from "@rcompat/io";
import test from "@rcompat/test";
import runtime from "@rcompat/runtime";

if (runtime.name === "bun") {
  const root = await runtime.projectRoot();

  const port = 41000 + Math.floor(1000 + Math.random() * 8000);
  const init = {
    target: `${process.platform}-${process.arch}`,
    url: `http://127.0.0.1:${port}/`,
    debug: false,
    width: 1280,
    height: 720,
  };

  type Result = {
    code: number | null;
    signal: string | null;
    output: string;
  };

  function launch(exe: string, args: string[],
    env: Record<string, string>, when = "", action?: () => Promise<void>):
    Promise<Result> {
    return new Promise(resolve => {
      const decoder = new TextDecoder();
      let output = "";
      let triggered = false;

      const child = io.spawn(exe, args, {
        stdio: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
        env: { ...process.env, ...env },
      });

      const observe = (chunk: Uint8Array) => {
        output += decoder.decode(chunk);
        if (triggered || when.length === 0 || !output.includes(when)) return;
        triggered = true;
        void (async () => {
          await action?.();
          child.kill("SIGTERM");
        })().catch(() => child.kill("SIGTERM"));
      };

      const consume = async (stream: ReadableStream<Uint8Array>) => {
        const reader = stream.getReader();

        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            observe(value);
          }
        } catch {
          // the stream errors away when the child dies underneath it
        }
      };

      const exit_status = child.status.then(
        ({ code, signal }) => ({ code, signal }),
        () => ({ code: 1, signal: null }),
      );

      void Promise.all([consume(child.stdout), consume(child.stderr)])
        .then(async () => {
          const { code, signal } = await exit_status;

          resolve({ code, signal, output });
        });
    });
  }

  const timeout = () => new Promise<Result>(resolve => {
    setTimeout(() => resolve({
      code: null, signal: null, output: "[timeout] launcher did not exit",
    }), 30000);
  });

  const server_js = `\
Bun.listen({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT),
  socket: {
    data(socket, chunk) {
      const path = String(chunk).split(" ")[1]?.split("?")[0];
      if (path === undefined || path === "/") return;
      socket.write("HTTP/1.1 200 OK\\r\\n" +
        "content-type: text/plain\\r\\n" +
        "content-length: 12\\r\\n" +
        "connection: close\\r\\n\\r\\npackaging-ok");
      socket.end();
    },
  },
});
console.log("[fake-server] bound port=" + process.env.PORT);
`;

  const create = async (name: string) => {
    const dir = root.join("build", name);
    await dir.directory.createDirectory();
    test.ended(() => dir.remove());
    return dir;
  };

  const failing = await create("launcher-failing-child");
  await failing.join("server.js").write("export {};\n");
  const child_main = failing.join("launcher.js");
  await child_main.write(launcher(init));

  test.case("propagates a failing child's exit code", async assert => {
    const result = await launch(runtime.bin, ["run", child_main.path],
      { NATIVE_TIMEOUT_MS: "1500" });

    assert(result.code).equals(1);
    assert(result.output).includes("[native] webview process starting");
    assert(result.output).includes("server up: false");
    assert(result.output)
      .includes("[native] webview process ended with code 1");
  });

  const production = await create("launcher-production");
  const exe = production.join("app");
  await production.join("launcher.js").write(launcher(init));
  await production.join("server.js").write(server_js);

  let compiled = false;
  const compile = async () => {
    if (compiled) return;
    const result = await io.run("bun build launcher.js --compile --outfile app",
      { cwd: production.path });
    if (!result.success) throw new Error(result.stderr);
    compiled = true;
  };

  test.case("pins the server port to the embedded URL", async assert => {
    await compile();
    const result = await Promise.race([
      launch(exe.path, [], { NATIVE_TIMEOUT_MS: "2500" }), timeout(),
    ]);

    assert(result.output).includes(`[fake-server] bound port=${port}`);
    assert(result.output).includes("[native] server up: false");
    assert(result.code).equals(1);
  });

  test.case("shuts down the re-exec'd child on SIGTERM", async assert => {
    await compile();
    const result = await Promise.race([
      launch(exe.path, [], { NATIVE_TIMEOUT_MS: "10000" },
        "[native] webview process starting"), timeout(),
    ]);

    assert(result.output).includes(`[fake-server] bound port=${port}`);
    assert(result.output).includes("[native] webview process starting");
    assert(result.output).not.includes("server up: ");
    assert(result.code).equals(0);
  });

  test.case("serves the app as a relocated, binary-only copy", async assert => {
    await compile();

    const relocated = await create("launcher-relocated");
    const relocated_exe = relocated.join("app");
    await exe.copy(relocated_exe);

    let probe_status = 0;
    let probe_body = "";
    const probe_server = async () => {
      for (let i = 0; i < 10; i++) {
        try {
          const response = await fetch(
            `http://127.0.0.1:${port}/_native_probe`,
            { signal: AbortSignal.timeout(1000) });
          probe_status = response.status;
          probe_body = await response.text();
          return;
        } catch {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
    };

    const result = await Promise.race([
      launch(relocated_exe.path, [], { NATIVE_TIMEOUT_MS: "15000" },
        "[native] webview process starting", probe_server), timeout(),
    ]);

    assert(result.output).not.includes("Cannot find module");
    assert(result.output).includes(`[fake-server] bound port=${port}`);
    assert(probe_status).equals(200);
    assert(probe_body).equals("packaging-ok");
    assert(result.output).includes("[native] webview process starting");
    assert(result.output).not.includes("server up: ");
    assert(result.code).equals(0);
  });
}