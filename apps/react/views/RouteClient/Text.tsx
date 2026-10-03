import route from "@/routes/route-client/text";
import { useState } from "react";
import is from "@rcompat/is";

export default function ClientRouteText() {
  const [result, setResult] = useState<string | null>(null);

  async function send() {
    const response = await route.post({ body: "hello" });
    setResult(await response.text());
  }

  return (
    <>
      <button onClick={send}>Send</button>
      {!is.null(result) && <span id="result">{result}</span>}
    </>
  );
}
