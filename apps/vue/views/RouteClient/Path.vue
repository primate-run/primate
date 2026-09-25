<script setup lang="ts">
import route from "@/routes/route-client/path/[name]";
import { ref } from "vue";

const result = ref(null);
const { name } = defineProps<{ name: string }>();
const localName = ref(name);

async function send() {
  const response = await route.post({ path: { name } });
  result.value = await response.json();
}
</script>

<template>
  <button @click="send">Send</button>
  <span id="local-name">{{ localName }}</span>
  <a id="same-route" href="/route-client/path/bar">next</a>
  <span v-if="result !== null" id="result">{{ JSON.stringify(result) }}</span>
</template>
