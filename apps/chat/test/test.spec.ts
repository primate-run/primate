import test from "@primate/test";

const browser = test.setup(import.meta.dirname, { transport: true });

test.ended(async () => await browser.close());

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function websocket(origin: string, query = "") {
  const url = new URL(`/ws${query}`, origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  return new Promise<WebSocket>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(socket), { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
}

function collect(socket: WebSocket, expected: number) {
  const messages: string[] = [];
  let complete!: () => void;
  const completed = new Promise<void>(resolve => { complete = resolve; });
  socket.addEventListener("message", event => {
    messages.push(String(event.data));
    if (messages.length === expected) complete();
  });
  return { completed, messages };
}

async function settle(collections: ReturnType<typeof collect>[]) {
  let timeout: ReturnType<typeof setTimeout>;
  const expired = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new Error("timed out waiting for WebSocket messages"));
    }, 5_000);
  });
  try {
    await Promise.race([
      Promise.all(collections.map(collection => collection.completed)),
      expired,
    ]);
  } finally {
    clearTimeout(timeout!);
  }
  await sleep(50);
}

async function close(sockets: WebSocket[]) {
  await Promise.all(sockets.map(socket => new Promise<void>(resolve => {
    socket.addEventListener("close", () => resolve(), { once: true });
    socket.close();
  })));
}

test.case("WebSocket defaults to exactly twenty messages", async assert => {
  await using tab = await browser.open();
  await tab.goto("/");
  const origin = tab.window.location.origin;
  const sockets = await Promise.all([
    websocket(origin),
    websocket(origin),
    websocket(origin),
  ]);

  try {
    const collections = sockets.map(socket => collect(socket, 20));
    for (let index = 1; index <= 21; index++) sockets[0].send(String(index));
    await settle(collections);

    for (const { messages } of collections) {
      assert(messages).equals(
        Array.from({ length: 20 }, (_, index) => String(index + 1)),
      );
    }
  } finally {
    await close(sockets);
  }
});

test.case("WebSocket limits each sender independently", async assert => {
  await using tab = await browser.open();
  await tab.goto("/");
  const origin = tab.window.location.origin;
  const sockets = await Promise.all([
    websocket(origin, "?limit=2"),
    websocket(origin, "?limit=3"),
    websocket(origin),
  ]);

  try {
    const collections = sockets.map(socket => collect(socket, 5));
    for (let index = 1; index <= 3; index++) sockets[0].send(`a${index}`);
    for (let index = 1; index <= 4; index++) sockets[1].send(`b${index}`);
    await settle(collections);

    for (const { messages } of collections) {
      assert(messages.toSorted()).equals(["a1", "a2", "b1", "b2", "b3"]);
    }
  } finally {
    await close(sockets);
  }
});
