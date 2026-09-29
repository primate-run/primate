import "../../client/protected.css";
import { marker } from "../../client/protected-marker.ts";

void import("../../client/protected-lazy.ts");

export default function BundleProtected() {
  return <main id="bundle-page" className="protected-bundle-marker">
    <span id="bundle-marker">{marker}</span>
    <a id="bundle-cross" href="/bundle-public">public</a>
  </main>;
}
