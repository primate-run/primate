import { Component } from "@angular/core";
import { request } from "app:angular";
import client from "primate/client";

@Component({
  template: `
    <span id="pathname">{{ request().url.pathname }}</span>
    <a id="next" href="/pathnamed">next</a>
    <button id="public-navigate" (click)="navigate()">navigate</button>
  `,
})
export default class Pathname {
  request = request;
  navigate = () => client.navigate("/pathnamed?from=navigate");
}
