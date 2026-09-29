import "../../client/protected.css";
import { marker } from "../../client/protected-marker.ts";

export default function BundleProtected() {
  return <main id="bundle-page" class="protected-bundle-marker">
    <span id="bundle-marker">{marker}</span>
    <a id="bundle-cross" href="/bundle-public">public</a>
  </main>;
}
