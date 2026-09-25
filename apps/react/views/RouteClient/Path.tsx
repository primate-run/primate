import route from "@/routes/route-client/path/[name]";
import { useState } from "react";

export default function Path(props: { name: string }) {
  const [result, setResult] = useState(null);
  const [localName] = useState(props.name);

  async function send() {
    const response = await route.post({ path: { name: props.name } });
    setResult(await response.json());
  }

  return <>
    <button onClick={send}>Send</button>
    <span id="local-name">{localName}</span>
    <a id="same-route" href="/route-client/path/bar">next</a>
    {result !== null && <span id="result">{JSON.stringify(result)}</span>}
  </>;
}
