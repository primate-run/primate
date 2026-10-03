<script setup>
import { ref } from "vue";
import route from "@/routes/route-client/json";
import client from "@primate/vue/client";

const result = ref(null);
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
  result.value = JSON.stringify(await response.json());
}
</script>

<template>
  <button @click="send">Send</button>
  <span v-if="result !== null" id="result">{{ result }}</span>
  <form :id="form.id" @submit="form.submit">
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
    <span v-if="form.submitted" id="structured-result">
      {{ JSON.stringify(form.result) }}
    </span>
    <span v-if="form.field('label').error" id="structured-error">
      {{ form.field("label").error }}
    </span>
    <span
      v-if="form.field('notifications[preferences][mode]').error"
      id="structured-nested-error"
    >
      {{ form.field("notifications[preferences][mode]").error }}
    </span>
  </form>
</template>
