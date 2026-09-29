import { Component, input } from "@angular/core";
import { request } from "app:angular";
import client from "primate/client";

@Component({
  template: `
    <span id="pathname">{{ request().url.pathname }}</span>
    <span id="query">{{ request().query.filter ?? "" }}</span>
    <span id="revision">{{ revision() }}</span>
    <a id="next" href="/pathnamed">next</a>
    <button id="public-navigate" (click)="navigate()">navigate</button>
    <button id="public-refresh" (click)="refresh()">refresh</button>
    <button id="shallow-navigate" (click)="shallow()">shallow</button>
  `,
})
export default class Pathname {
  revision = input.required<number>();
  request = request;
  navigate = () => client.navigate("/pathnamed?from=navigate");
  refresh = () => client.refresh().then(result => {
    document.documentElement.dataset.refresh = String(result);
  });
  shallow = () => client.navigate("/pathname?filter=a", { shallow: true });
}
