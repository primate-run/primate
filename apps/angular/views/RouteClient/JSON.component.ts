import route from "@/routes/route-client/json";
import { ChangeDetectorRef, Component, inject } from "@angular/core";
import client from "@primate/angular/client";

@Component({
  template: `
    <button (click)="send()">Send</button>
    @if (result !== null) { <span id="result">{{ result }}</span> }
    <form [id]="form.id" (submit)="form.submit($event)">
      <input id="structured-label" name="label" value="valid" />
      <input type="hidden" name="notifications[channels]" value="email" />
      <input type="hidden" name="notifications[channels]" value="push" />
      <input type="checkbox" name="notifications[enabled]" checked />
      <input
        type="checkbox"
        name="notifications[preferences][desktop]"
        checked
      />
      <input type="checkbox" name="notifications[preferences][bell]" />
      <input
        id="structured-mode"
        name="notifications[preferences][mode]"
        value="quiet"
      />
      <button id="structured-send" type="submit">Save</button>
      @if (form.submitted()) {
        <span id="structured-result">{{ stringify(form.result()) }}</span>
      }
      @if (form.field("label").error()) {
        <span id="structured-error">{{ form.field("label").error() }}</span>
      }
      @if (form.field("notifications[preferences][mode]").error()) {
        <span id="structured-nested-error">
          {{ form.field("notifications[preferences][mode]").error() }}
        </span>
      }
    </form>
  `,
})
export default class JSONComponent {
  #cdr = inject(ChangeDetectorRef);
  result: string | null = null;
  stringify = JSON.stringify;
  form = client.form(route.post, {
    serialize(data) {
      return {
        label: String(data.get("label")),
        notifications: {
          enabled: data.has("notifications[enabled]"),
          channels: data.getAll("notifications[channels]").map(String),
          preferences: {
            desktop: data.has("notifications[preferences][desktop]"),
            bell: data.has("notifications[preferences][bell]"),
            mode: String(data.get("notifications[preferences][mode]")),
          },
        },
      };
    },
  });

  async send() {
    const response = await route.post({ body: { foo: "bar" } });
    this.result = JSON.stringify(await response.json());
    this.#cdr.detectChanges();
  }
}
