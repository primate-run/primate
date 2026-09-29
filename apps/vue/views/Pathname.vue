<script setup lang="ts">
import { useRequest } from "app:vue";
import client from "primate/client";
const request = useRequest();
const { revision } = defineProps<{ revision: number }>();
const refresh = () => client.refresh().then(result => {
  document.documentElement.dataset.refresh = String(result);
});
</script>

<template>
  <span id="pathname">{{ request.url.pathname }}</span>
  <span id="query">{{ request.query.filter ?? "" }}</span>
  <span id="revision">{{ revision }}</span>
  <a id="next" href="/pathnamed">next</a>
  <button id="public-navigate" @click="client.navigate('/pathnamed?from=navigate')">navigate</button>
  <button id="public-refresh" @click="refresh">refresh</button>
  <button id="shallow-navigate" @click="client.navigate('/pathname?filter=a', { shallow: true })">shallow</button>
</template>
