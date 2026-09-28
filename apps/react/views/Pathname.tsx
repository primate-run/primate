import { useRequest } from "app:react";
import client from "primate/client";
import query_route from "@/routes/route-client/query";
import { useState } from "react";

export default function Pathname() {
  const request = useRequest();
  const [query, setQuery] = useState("");

  return <>
    <span id="pathname">{request.url.pathname}</span>
    <span id="query">{request.query.filter ?? ""}</span>
    <input id="local-state" defaultValue="initial" />
    <a id="next" href="/pathnamed">next</a>
    <button id="public-navigate" onClick={() =>
      client.navigate("/pathnamed?from=navigate")
    }>navigate</button>
    <button id="shallow-navigate" onClick={() =>
      client.navigate("/pathname?filter=a", { shallow: true })
    }>shallow a</button>
    <button id="shallow-b" onClick={() =>
      client.navigate("/pathname?filter=b", { shallow: true })
    }>shallow b</button>
    <button id="shallow-replace" onClick={() =>
      client.navigate("/pathname?filter=c", { replace: true, shallow: true })
    }>replace</button>
    <button id="slow-navigate" onClick={() =>
      client.navigate("/pathnamed?slow=1")
    }>slow</button>
    <button id="route-query" onClick={async () => {
      const response = await query_route.get({
        query: { sortBy: "created at" },
      });
      setQuery((await response.json()).sortBy);
    }}>query route</button>
    <span id="route-query-result">{query}</span>
  </>;
}
