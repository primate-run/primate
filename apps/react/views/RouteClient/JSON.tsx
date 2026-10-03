import route from "@/routes/route-client/json";
import client from "@primate/react/client";
import { useState } from "react";
import is from "@rcompat/is";

export default function ClientRouteJSON() {
  const [result, setResult] = useState<string | null>(null);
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
      {!is.null(result) && <span id="result">{result}</span>}
      <form id={form.id} onSubmit={form.submit}>
        <input id="structured-label" name="label" defaultValue="valid" />
        <input type="hidden" name="notifications[channels]" value="email" />
        <input type="hidden" name="notifications[channels]" value="push" />
        <input type="checkbox" name="notifications[enabled]" defaultChecked />
        <input
          type="checkbox"
          name="notifications[preferences][desktop]"
          defaultChecked
        />
        <input type="checkbox" name="notifications[preferences][bell]" />
        <input
          id="structured-mode"
          name="notifications[preferences][mode]"
          defaultValue="quiet"
        />
        <button id="structured-send" type="submit">Save</button>
        {form.submitted && <span id="structured-result">
          {JSON.stringify(form.result)}
        </span>}
        {!is.null(form.field("label").error) && <span id="structured-error">
          {form.field("label").error}
        </span>}
        {!is.null(form.field("notifications[preferences][mode]").error)
          && <span id="structured-nested-error">
            {form.field("notifications[preferences][mode]").error}
          </span>}
      </form>
    </>
  );
}
