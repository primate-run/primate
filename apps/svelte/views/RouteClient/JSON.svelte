<script>
  import route from "@/routes/route-client/json";
  import client from "@primate/svelte/client";

  let result = $state(null);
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
    result = await response.json();
  }
</script>

<button onclick={send}>Send</button>
{#if result !== null}
  <span id="result">{JSON.stringify(result)}</span>
{/if}

<form id={$form.id} onsubmit={$form.submit}>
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
  {#if $form.submitted}
    <span id="structured-result">{JSON.stringify($form.result)}</span>
  {/if}
  {#if $form.field("label").error}
    <span id="structured-error">{$form.field("label").error}</span>
  {/if}
  {#if $form.field("notifications[preferences][mode]").error}
    <span id="structured-nested-error">
      {$form.field("notifications[preferences][mode]").error}
    </span>
  {/if}
</form>
