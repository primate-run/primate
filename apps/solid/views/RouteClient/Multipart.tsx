import route from "@/routes/route-client/multipart";
import { createSignal } from "solid-js";
import is from "@rcompat/is";

export default function ClientRouteMultipart() {
  const [result, setResult] = createSignal<string | null>(null);

  async function send() {
    const body = new FormData();
    body.append("foo", "bar");
    body.append("file", new File(["hello"], "hello.txt", { type: "text/plain" }));
    const response = await route.post({ body });
    setResult(JSON.stringify(await response.json()));
  }

  return (
    <>
      <button onClick={send}>Send</button>
      {!is.null(result()) && <span id="result">{result()}</span>}
    </>
  );
}
