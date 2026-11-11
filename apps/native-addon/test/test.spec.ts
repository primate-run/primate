import env from "@rcompat/env";
import fs from "@rcompat/fs";
import io from "@rcompat/io";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";
import build from "primate/build";

const app = fs.ref(import.meta.dirname).directory;

test.case("native-addon production output runs without node_modules",
  async assert => {
    await build(app, { mode: "production" });
    const output = app.join("build");
    const files = await output.files({ recursive: true });
    assert(files.some(file => file.extension === ".node")).true();
    assert(await output.join(".primate-validate-routes.js").exists()).false();

    const temporary = fs.ref(env.try("TMPDIR") ?? env.try("TEMP")
      ?? "/tmp");
    const isolated = temporary
      .join(`primate-native-addon-${crypto.randomUUID()}`);
    await isolated.createDirectory({ recursive: false });
    let child: ReturnType<typeof io.spawn> | undefined;
    let collected: Promise<unknown> | undefined;
    let diagnostics = "";
    try {
      for (const file of files) {
        const destination = isolated.join(file.relativeTo(output));
        await destination.directory.createDirectory();
        await file.copy(destination);
      }
      await isolated.join("package.json").writeJSON({ type: "module" });
      assert(await isolated.join("node_modules").exists()).false();

      const port = 20_000 + Number.parseInt(
        crypto.randomUUID().slice(0, 4), 16,
      ) % 30_000;
      const entry = isolated.join("server.js").path;
      child = io.spawn(runtime.bin, runtime.name === "deno"
        ? ["run", "--allow-all", entry]
        : [entry], {
        cwd: isolated.path,
        env: {
          ...env.toJSON(),
          HOST: "127.0.0.1",
          NODE_PATH: "",
          PORT: String(port),
        },
        timeout: 30_000,
      });
      const collect = (stream: ReadableStream<Uint8Array> | null) =>
        stream?.pipeTo(new WritableStream({
          write(bytes) {
            diagnostics += new TextDecoder().decode(bytes);
          },
        }));
      collected = Promise.all([collect(child.stdout), collect(child.stderr)]);
      let result: Response | undefined;
      for (let attempt = 0; attempt < 100 && is.undefined(result); attempt++) {
        try {
          result = await fetch(`http://127.0.0.1:${port}/`, {
            signal: AbortSignal.timeout(1_000),
          });
        } catch {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
      if (is.undefined(result)) {
        throw new Error("isolated native server did not start:\n"
          + diagnostics);
      }
      assert(result.status).equals(200);
      assert(result.headers.get("content-type")).equals("image/png");
      const bytes = new Uint8Array(await result.arrayBuffer());
      assert([...bytes.slice(0, 8)]).equals([137, 80, 78, 71, 13, 10, 26, 10]);
      const png = new DataView(bytes.buffer);
      assert(png.getUint32(16)).equals(2);
      assert(png.getUint32(20)).equals(3);
    } finally {
      child?.kill("SIGTERM");
      await child?.status;
      await collected;
      await isolated.remove();
    }
  });
