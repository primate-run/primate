import { useRequest } from "app:react";
import navigate from "primate/navigate";

export default function Pathname() {
  const request = useRequest();

  return <>
    <span id="pathname">{request.url.pathname}</span>
    <span id="navigation-state">{JSON.stringify(navigate.state())}</span>
    <a id="previous" href="/pathname">previous</a>
  </>;
}
