import "../../client/protected.css";
import client from "../../client/protected-marker.ts";

export default function BundleProtected() {
  return <main id="bundle-page" class="protected-bundle-marker">
    <span id="bundle-marker">{client.marker}</span>
    <a id="bundle-cross" href="/bundle-public">public</a>
  </main>;
}
