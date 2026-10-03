import route from "@/routes/route-client/path/[name]";
import { createSignal } from "solid-js";
import is from "@rcompat/is";

export default function Path(props: { name: string }) {
  const [result, setResult] = createSignal(null);
  const [localName] = createSignal(props.name);

  async function send() {
    const response = await route.post({ path: { name: props.name } });
    setResult(await response.json());
  }

  return <>
    <button onClick={send}>Send</button>
    <span id="local-name">{localName()}</span>
    <a id="same-route" href="/route-client/path/bar">next</a>
    {!is.null(result()) && <span id="result">{JSON.stringify(result())}</span>}
  </>;
}
