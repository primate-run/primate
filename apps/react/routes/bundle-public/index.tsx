import "../../client/public.css";
import client from "../../client/public-marker.ts";
import navigate from "primate/navigate";

export default function BundlePublic() {
  return <main id="bundle-page" className="public-bundle-marker">
    <span id="bundle-marker">{client.marker}</span>
    <span id="navigation-state">{JSON.stringify(navigate.state())}</span>
    <a id="bundle-within" href="/bundle-public/next">within</a>
    <a id="bundle-cross" href="/bundle-protected">protected</a>
    <button id="bundle-cross-state" onClick={() => navigate(
      "/bundle-protected",
      { state: { private: "public partition" } },
    )}>protected with state</button>
    <button id="bundle-cross-replace-state" onClick={() => navigate(
      "/bundle-protected",
      { replace: true, state: { private: "public partition" } },
    )}>replace with state</button>
  </main>;
}
