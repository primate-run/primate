import { useRequest } from "app:react";
import navigate from "primate/navigate";
import query_route from "@/routes/route-client/query";
import { useState } from "react";

const refresh = () => navigate.refresh().then(result => {
  document.documentElement.dataset.refresh = String(result);
});

export default function Pathname({ revision }: { revision: number }) {
  const request = useRequest();
  const [query, setQuery] = useState("");
  const [state_result, setStateResult] = useState("");

  return <>
    <span id="pathname">{request.url.pathname}</span>
    <span id="query">{request.query.filter ?? ""}</span>
    <span id="revision">{revision}</span>
    <span id="navigation-state">{JSON.stringify(navigate.state())}</span>
    <span id="state-result">{state_result}</span>
    <input id="local-state" defaultValue="initial" />
    <a id="next" href="/pathnamed">next</a>
    <button id="public-navigate" onClick={() =>
      navigate("/pathnamed?from=navigate")
    }>navigate</button>
    <button id="state-navigate" onClick={() => navigate("/pathnamed", {
      state: {
        "$$primate_navigation$$": "application value",
        filters: ["open", "mine"],
        returnTo: "/pathname",
      },
    })}>navigate with state</button>
    <button id="replace-state" onClick={() => navigate(
      "/pathnamed?from=replace",
      { replace: true, state: { returnTo: "/pathname" } },
    )}>replace with state</button>
    <button id="public-refresh" onClick={refresh}>refresh</button>
    <button id="shallow-navigate" onClick={() =>
      navigate("/pathname?filter=a", { shallow: true })
    }>shallow a</button>
    <button id="shallow-b" onClick={() =>
      navigate("/pathname?filter=b", { shallow: true })
    }>shallow b</button>
    <button id="shallow-replace" onClick={() =>
      navigate("/pathname?filter=c", { replace: true, shallow: true })
    }>replace</button>
    <button id="slow-navigate" onClick={() =>
      navigate("/pathnamed?slow=1", { state: { stale: true } })
    }>slow</button>
    <button id="failed-state" onClick={async () => {
      await navigate("/pathnamed?failed=1", { state: { failed: true } });
      setStateResult(String(JSON.stringify(navigate.state())));
    }}>failed state</button>
    <button id="invalid-state" onClick={async () => {
      try {
        await navigate("/pathnamed", { state: { invalid: () => undefined } });
      } catch {
        setStateResult("rejected");
      }
    }}>invalid state</button>
    <button id="route-query" onClick={async () => {
      const response = await query_route.get({
        query: { sortBy: "created at" },
      });
      setQuery((await response.json()).sortBy);
    }}>query route</button>
    <span id="route-query-result">{query}</span>
  </>;
}
