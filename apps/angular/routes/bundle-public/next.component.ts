import { Component } from "@angular/core";

@Component({
  styles: [`.public-bundle-marker { color: rgb(1, 2, 3); }`],
  template: `<main id="bundle-page" class="public-bundle-marker">
    <span id="bundle-marker">PUBLIC_WITHIN_GROUP</span>
    <a id="bundle-back" href="/bundle-public">public</a>
  </main>`,
})
export default class BundlePublicNext { }
