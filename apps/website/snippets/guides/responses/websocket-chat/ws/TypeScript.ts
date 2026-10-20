import p from "pema";
import response from "primate/response";
import route from "primate/route";

type Socket = { send(data: string | Uint8Array): void };

const sockets = new Set<Socket>();

export default route({
  get(request) {
    // limit the number of messages a client can send
    const limit = p.loose.uint.default(20).parse(request.query.try("limit"));
    let messages = 0;
    return response.ws({
      close(socket) {
        sockets.delete(socket);
      },
      message(_, message) {
        if (messages >= limit) return;
        messages++;
        for (const socket of sockets) socket.send(message);
      },
      open(socket) {
        sockets.add(socket);
      },
    });
  },
});
