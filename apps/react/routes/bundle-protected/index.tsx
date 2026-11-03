import "../../client/protected.css";
import client from "../../client/protected-marker.ts";
import navigate from "primate/navigate";

void import("../../client/protected-lazy.ts");

export default function BundleProtected() {
  return <main id="bundle-page" className="protected-bundle-marker">
    <span id="bundle-marker">{client.marker}</span>
    <span id="navigation-state">{JSON.stringify(navigate.state())}</span>
    <a id="bundle-cross" href="/bundle-public">public</a>
  </main>;
}
