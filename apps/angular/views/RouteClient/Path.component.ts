import route from "@/routes/route-client/path/[name]";
import { Component, input, OnInit, signal } from "@angular/core";

@Component({
  template: `
    <button (click)="send()">Send</button>
    <span id="local-name">{{ localName() }}</span>
    <a id="same-route" href="/route-client/path/bar">next</a>
    @if (result() !== null) {
      <span id="result">{{ stringify(result()) }}</span>
    }
  `,
})
export default class Path implements OnInit {
  name = input.required<string>();
  localName = signal("");
  result = signal<unknown>(null);
  stringify = JSON.stringify;

  ngOnInit() {
    this.localName.set(this.name());
  }

  async send() {
    const response = await route.post({ path: { name: this.name() } });
    this.result.set(await response.json());
  }
}
