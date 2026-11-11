type Imports = {
  importObject: WebAssembly.Imports & {
    intrinsics: { memory: WebAssembly.Memory };
  };
  setWasmExports(exports: unknown): void;
};

type Kotlin = {
  bootstrapCount(): number;
  dispatch(method: string, path: string, host: object): Promise<string>;
  registry(path: string): string;
  sseClose(id: number): void;
  sseStart(id: number, source: object): void;
  wsClose(id: number, socket: object, code: number, reason: string): void;
  wsDiscard(id: number): void;
  wsMessage(id: number, socket: object, message: string, binary: boolean): void;
  wsOpen(id: number, socket: object): void;
};

function instantiate(bytes: Uint8Array, imports: Imports): Kotlin {
  const options = {
    builtins: ["js-string"],
    importedStringConstants: "'",
  };
  const copied = new Uint8Array(bytes.byteLength);
  copied.set(bytes);
  const compiled = new WebAssembly.Module(copied.buffer, options);
  const instance = new WebAssembly.Instance(compiled, imports.importObject);
  const exports = instance.exports as unknown as Kotlin & { _start(): void };
  const memory = imports.importObject.intrinsics.memory;
  // Kotlin 2.4.21's generated loader installs a compatibility object after
  // instantiation. Mirror that loader exactly while loading Primate-owned
  // bytes instead of executing its runtime-specific top-level loader.
  const memory_proxy = new Proxy(memory, {
    get(target, property) {
      return Reflect.get(target, property);
    },
  });
  const wasm_exports = new Proxy(memory_proxy, {
    get(target, property) {
      if (property === "memory") return target;
      throw new Error("unsupported Kotlin WASM export access");
    },
  });
  imports.setWasmExports(wasm_exports);
  exports._start();
  return exports;
}

let current: {
  generation: string;
  initialized: Promise<Kotlin>;
} | undefined;

function wasm(bytes: Uint8Array, imports: Imports, generation = "default") {
  if (current?.generation === generation) return current.initialized;
  const initialized = Promise.resolve().then(() => instantiate(bytes, imports));
  current = { generation, initialized };
  initialized.catch(() => {
    if (current?.initialized === initialized) current = undefined;
  });
  return initialized;
}

export type { Imports, Kotlin };
export default wasm;
