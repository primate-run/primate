import build from "#build/index";
import type ServeApp from "#serve/App";
import runtime from "@rcompat/runtime";

export type TestApp = {
  request(url: string | URL, init?: RequestInit): Promise<Response>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
};

export default async function test_app(dirname: string): Promise<TestApp> {
  const root = await runtime.projectRoot(dirname);
  const outdir = `.primate-test-${crypto.randomUUID()}`;
  const output = root.join(outdir);
  let app: ServeApp;
  try {
    const built = await build(root, { mode: "testing", outdir });
    app = await built.test();
  } catch (error) {
    if (await output.exists()) await output.remove({ recursive: true });
    throw error;
  }

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    app.stop();
    if (await output.exists()) await output.remove({ recursive: true });
  }

  return {
    request(url, init) {
      if (closed) throw new Error("Test application is closed");
      return app.request(new Request(url, init));
    },
    close,
    [Symbol.asyncDispose]: close,
  };
}
