import { request } from "app:solid";
import client from "primate/client";

export default function Pathname() {
  return <>
    <span id="pathname">{request().url.pathname}</span>
    <span id="query">{request().query.filter ?? ""}</span>
    <a id="next" href="/pathnamed">next</a>
    <button id="public-navigate" onClick={() => client.navigate("/pathnamed?from=navigate")}>navigate</button>
    <button id="shallow-navigate" onClick={() =>
      client.navigate("/pathname?filter=a", { shallow: true })
    }>shallow</button>
  </>;
}
