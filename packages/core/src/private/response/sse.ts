import response from "#response";
import http from "@rcompat/http";

type Source = {
  close(): void;
  send(data: string): void;
  send(name: string, data: unknown): void;
};
type Cleanup = void | (() => void);
type Body = (source: Source) => Cleanup;

const encode = (input: string) => new TextEncoder().encode(input);

function event_name(name: string): string {
  for (const character of name) {
    const code = character.charCodeAt(0);
    if (code <= 31 || code === 127) {
      throw new TypeError("SSE event names must contain no controls");
    }
  }
  if (name === "") throw new TypeError("SSE event names must not be empty");
  return name;
}

const handle = (body: Body) => {
  let cleanup: Cleanup;
  let closed = false;
  let cleaned = false;
  let setup = false;

  const clean = () => {
    if (!setup || cleaned) return;
    cleaned = true;
    cleanup?.();
  };

  return new ReadableStream({
    cancel() {
      if (closed) return;
      closed = true;
      clean();
    },
    start(controller) {
      cleanup = body({
        close() {
          if (closed) return;
          closed = true;
          try {
            clean();
          } finally {
            controller.close();
          }
        },
        send(name: string, ...args: [] | [unknown]) {
          if (closed) return;
          const unnamed = args.length === 0;
          const event = unnamed ? "" : `event: ${event_name(name)}\n`;
          const _data = JSON.stringify(unnamed ? name : args[0]);
          controller.enqueue(encode(`${event}data:${_data}\n\n`));
        },
      });
      setup = true;
      if (closed) clean();
    },
  });
};

/**
 * Open a server-sent event stream
 * @param body implementation body
 * @param options response options
 * @return Response rendering function
 */
export default response<Body>(http.MIME.TEXT_EVENT_STREAM, handle);
