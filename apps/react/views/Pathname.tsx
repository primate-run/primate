import { useRequest } from "app:react";
import client from "primate/client";

export default function Pathname() {
  const request = useRequest();

  return <>
    <span id="pathname">{request.url.pathname}</span>
    <a id="next" href="/pathnamed">next</a>
    <button id="public-navigate" onClick={() => client.navigate("/pathnamed?from=navigate")}>navigate</button>
  </>;
}
