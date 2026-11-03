import { Component } from "@angular/core";
import client from "../../client/public-marker.ts";

@Component({
  styles: [`.public-bundle-marker { color: rgb(1, 2, 3); }`],
  template: `<main id="bundle-page" class="public-bundle-marker">
    <span id="bundle-marker">{{ marker }}</span>
    <a id="bundle-within" href="/bundle-public/next">within</a>
    <a id="bundle-cross" href="/bundle-protected">protected</a>
  </main>`,
})
export default class BundlePublic {
  marker = client.marker;
}
