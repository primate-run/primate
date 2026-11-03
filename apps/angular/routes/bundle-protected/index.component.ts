import { Component } from "@angular/core";
import client from "../../client/protected-marker.ts";

@Component({
  styles: [`.protected-bundle-marker { color: rgb(4, 5, 6); }`],
  template: `<main id="bundle-page" class="protected-bundle-marker">
    <span id="bundle-marker">{{ marker }}</span>
    <a id="bundle-cross" href="/bundle-public">public</a>
  </main>`,
})
export default class BundleProtected {
  marker = client.marker;
}
