import { Component } from "@angular/core";
import { request } from "app:angular";
import client from "primate/client";

@Component({
  template: `
    <span id="pathname">{{ request().url.pathname }}</span>
    <span id="query">{{ request().query.filter ?? "" }}</span>
    <a id="next" href="/pathnamed">next</a>
    <button id="public-navigate" (click)="navigate()">navigate</button>
    <button id="shallow-navigate" (click)="shallow()">shallow</button>
  `,
})
export default class Pathname {
  request = request;
  navigate = () => client.navigate("/pathnamed?from=navigate");
  shallow = () => client.navigate("/pathname?filter=a", { shallow: true });
}
