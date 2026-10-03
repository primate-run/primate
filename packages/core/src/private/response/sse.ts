import response from "#response";
import http from "@rcompat/http";
import is from "@rcompat/is";

type Source = {
  close(): void;
  send(name: string, data: unknown): void;
};
type Cleanup = void | (() => void);
type Body = (source: Source) => Cleanup;

const encode = (input: string) => new TextEncoder().encode(input);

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
        send(name, data) {
          if (closed) return;
          const event = is.undefined(data) ? "" : `event: ${name}\n`;
          const _data = JSON.stringify(is.undefined(data) ? name : data);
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
