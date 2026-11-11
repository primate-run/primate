import test from "@primate/test";

const browser = test.setup(import.meta.dirname, { transport: true });
const sleep = (milliseconds: number) =>
  new Promise(resolve => setTimeout(resolve, milliseconds));

test.ended(async () => await browser.close());

function websocket(origin: string, scope: string) {
  const url = new URL(`/response/ws?scope=${scope}`, origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  const values: string[] = [];
  let complete!: () => void;
  const received = new Promise<void>(resolve => { complete = resolve; });
  socket.addEventListener("message", event => {
    values.push(String(event.data));
    if (values.length === 2) complete();
  });
  const opened = new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  return { opened, received, socket, values };
}

test.case("Kotlin SSE streams isolate and clean up live handles",
  async assert => {
    await using tab = await browser.open();
    const responses = await Promise.all(["A", "B"].map(scope =>
      tab.fetch(`/response/sse?scope=${scope}`)));
    assert(await Promise.all(responses.map(response => response.text())))
      .equals([
        "event: scope\ndata:\"A\"\n\n",
        "event: scope\ndata:\"B\"\n\n",
      ]);

    const held = await tab.fetch("/response/sse?scope=cancel&hold=1");
    const reader = held.body!.getReader();
    assert(new TextDecoder().decode((await reader.read()).value))
      .equals("event: scope\ndata:\"cancel\"\n\n");
    assert(await tab.json("/response/sse?scope=cancel&emit=1"))
      .equals({ sent: true });
    assert(new TextDecoder().decode((await reader.read()).value))
      .equals("event: late\ndata:\"cancel\"\n\n");
    await reader.cancel();
    await sleep(25);
    assert(await tab.json("/response/sse?scope=cancel&probe=1"))
      .equals({ cleanups: 1 });
    assert(await tab.json("/response/sse?scope=cancel&emit=1"))
      .equals({ sent: false });
  });

test.case("Kotlin explicit response types cross the Wasm boundary",
  async assert => {
    await using tab = await browser.open();
    const text = await tab.fetch("/response/helpers?type=text");
    assert(text.status).equals(202);
    assert(await text.text()).equals("created");
    const json = await tab.fetch("/response/helpers?type=json");
    assert(json.status).equals(201);
    assert(await json.json()).equals({ ok: true });
    const binary = await tab.fetch("/response/helpers?type=binary");
    assert([...new Uint8Array(await binary.arrayBuffer())])
      .equals([0, 127, 128, 255]);
    const aborted = await tab.fetch("/response/helpers?type=abort");
    assert(aborted.status).equals(418);
    assert(await aborted.text()).equals("teapot");
    assert((await tab.fetch("/response/helpers?type=null")).status).equals(204);
  });

test.case("Kotlin WebSockets isolate concurrent callback handles",
  async assert => {
    await using tab = await browser.open();
    await tab.goto("/");
    const connections = [
      websocket(tab.window.location.origin, "A"),
      websocket(tab.window.location.origin, "B"),
    ];
    await Promise.all(connections.map(({ opened }) => opened));
    connections[0].socket.send("one");
    connections[1].socket.send("two");
    await Promise.race([
      Promise.all(connections.map(({ received }) => received)),
      sleep(5_000).then(() => {
        throw new Error("timed out waiting for Kotlin WebSocket messages");
      }),
    ]);
    assert(connections.map(({ values }) => values)).equals([
      ["open-A", "A:one"],
      ["open-B", "B:two"],
    ]);
    await Promise.all(connections.map(({ socket }) =>
      new Promise<void>(resolve => {
        socket.addEventListener("close", () => resolve(), { once: true });
        socket.send("close");
      })));
    await sleep(25);
    assert(await tab.json("/response/ws?scope=A&probe=1"))
      .equals({ closures: 1 });
    assert(await tab.json("/response/ws?scope=B&probe=1"))
      .equals({ closures: 1 });
  });

test.case("Kotlin rejects a non-upgrade WebSocket request", async assert => {
  await using tab = await browser.open();
  const rejected = await tab.fetch("/response/ws?scope=rejected");
  assert(rejected.status).equals(400);
  assert(await tab.json("/response/ws?scope=rejected&probe=1"))
    .equals({ closures: 0 });
});
