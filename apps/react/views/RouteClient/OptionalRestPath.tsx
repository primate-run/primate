import route from "@/routes/route-client/optional-rest-path/[[...name]]";
import { useState } from "react";
import is from "@rcompat/is";

export default function Path(props: { name: string }) {
  const [result, setResult] = useState(null);

  async function send() {
    const response = await route.post({ path: { name: props.name } });
    setResult(await response.json());
  }

  return <>
    <button onClick={send}>Send</button>
    {!is.null(result) && <span id="result">{JSON.stringify(result)}</span>}
  </>;
}
