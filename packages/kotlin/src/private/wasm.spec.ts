import type { Imports } from "#wasm";
import wasm from "#wasm";
import test from "@rcompat/test";

test.case("propagates invalid compiler output", async assert => {
  let failure: unknown;
  try {
    await wasm(new Uint8Array([0]), {} as Imports);
  } catch (error) {
    failure = error;
  }
  assert(failure instanceof WebAssembly.CompileError).true();
});
