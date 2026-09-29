import "../../client/public.css";
import { marker } from "../../client/public-marker.ts";

export default function BundlePublic() {
  return <main id="bundle-page" className="public-bundle-marker">
    <span id="bundle-marker">{marker}</span>
    <a id="bundle-within" href="/bundle-public/next">within</a>
    <a id="bundle-cross" href="/bundle-protected">protected</a>
  </main>;
}
