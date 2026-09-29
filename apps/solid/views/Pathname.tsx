import { request } from "app:solid";
import client from "primate/client";

const refresh = () => client.refresh().then(result => {
  document.documentElement.dataset.refresh = String(result);
});

export default function Pathname(props: { revision: number }) {
  return <>
    <span id="pathname">{request().url.pathname}</span>
    <span id="query">{request().query.filter}</span>
    <span id="revision">{props.revision}</span>
    <a id="next" href="/pathnamed">next</a>
    <button id="public-navigate" onClick={() => client.navigate("/pathnamed?from=navigate")}>navigate</button>
    <button id="public-refresh" onClick={refresh}>refresh</button>
    <button id="shallow-navigate" onClick={() =>
      client.navigate("/pathname?filter=a", { shallow: true })
    }>shallow</button>
  </>;
}
