import type Data from "#client/Data";
import type { DeferredDescriptor } from "#deferred";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

type ViewFrame = {
  type: "view";
  data: Data;
  deferred: DeferredDescriptor[];
};

type ResolveFrame = { type: "resolve"; id: number; value?: unknown };
type RejectFrame = {
  type: "reject";
  id: number;
  error: { message: string; name: string };
};
type Frame = ViewFrame | ResolveFrame | RejectFrame;

type Settlement = {
  promise: Promise<unknown>;
  reject: (error: unknown) => void;
  resolve: (value: unknown) => void;
};

function settlement(): Settlement {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  // A boundary may attach after a fast rejection arrives.
  void promise.catch(() => undefined);
  return { promise, reject, resolve };
}

function error({ message, name }: RejectFrame["error"]) {
  const value = new Error(message);
  value.name = name;
  return value;
}

async function read(response: Response): Promise<Data> {
  if (is.null(response.body)) {
    throw new Error("Deferred page response has no body");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const settlements = new Map<number, Settlement>();
  let buffer = "";

  async function frame(): Promise<Frame | undefined> {
    for (;;) {
      const newline = buffer.indexOf("\n");
      if (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line !== "") return JSON.parse(line) as Frame;
      }
      const chunk = await reader.read();
      if (chunk.done) {
        buffer += decoder.decode();
        if (buffer !== "") {
          const last = buffer;
          buffer = "";
          return JSON.parse(last) as Frame;
        }
        return undefined;
      }
      buffer += decoder.decode(chunk.value, { stream: true });
    }
  }

  const initial = await frame();
  if (is.undefined(initial) || initial.type !== "view") {
    throw new Error("Deferred page response is missing its view frame");
  }

  const source = initial.data.props as Dict | Dict[];
  const targets = is.array(source) ? source : [source];
  for (const { id, index, key } of initial.deferred) {
    const current = settlement();
    settlements.set(id, current);
    targets[index]![key] = current.promise;
  }

  void (async () => {
    try {
      for (
        let next = await frame();
        !is.undefined(next);
        next = await frame()
      ) {
        if (next.type === "view") {
          throw new Error("Unexpected deferred view frame");
        }
        const current = settlements.get(next.id);
        if (is.undefined(current)) continue;
        settlements.delete(next.id);
        if (next.type === "resolve") current.resolve(next.value);
        else current.reject(error(next.error));
      }
      if (settlements.size > 0) {
        throw new Error("Deferred page response ended early");
      }
    } catch (cause) {
      for (const current of settlements.values()) current.reject(cause);
      settlements.clear();
    }
  })();

  return initial.data;
}

export default read;
