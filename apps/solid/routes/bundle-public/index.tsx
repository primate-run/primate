import "../../client/public.css";
import client from "../../client/public-marker.ts";

export default function BundlePublic() {
  return <main id="bundle-page" class="public-bundle-marker">
    <span id="bundle-marker">{client.marker}</span>
    <a id="bundle-within" href="/bundle-public/next">within</a>
    <a id="bundle-cross" href="/bundle-protected">protected</a>
  </main>;
}
