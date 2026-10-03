import route from "@/routes/route-client/json";
import client from "@primate/solid/client";
import { createSignal } from "solid-js";

export default function RouteClientJSON() {
  const [result, setResult] = createSignal<string | null>(null);
  const form = client.form(route.post, {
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

  async function send() {
    const response = await route.post({ body: { foo: "bar" } });
    setResult(JSON.stringify(await response.json()));
  }

  return (
    <>
      <button onClick={send}>Send</button>
      {result() !== null && <span id="result">{result()}</span>}
      <form id={form.id} onSubmit={form.submit}>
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
        {form.submitted && <span id="structured-result">
          {JSON.stringify(form.result)}
        </span>}
        {form.field("label").error !== null && <span id="structured-error">
          {form.field("label").error}
        </span>}
        {form.field("notifications[preferences][mode]").error !== null
          && <span id="structured-nested-error">
            {form.field("notifications[preferences][mode]").error}
          </span>}
      </form>
    </>
  );
}
