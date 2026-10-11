<script setup lang="ts">
import { useRequest } from "app:vue";
import navigate from "primate/navigate";
const request = useRequest();
const { revision } = defineProps<{ revision: number }>();
const refresh = () => navigate.refresh().then(result => {
  document.documentElement.dataset.refresh = String(result);
});
</script>

<template>
  <span id="pathname">{{ request.url.pathname }}</span>
  <span id="query">{{ request.query.filter ?? "" }}</span>
  <span id="revision">{{ revision }}</span>
  <a id="next" href="/pathnamed">next</a>
  <button id="public-navigate" @click="navigate('/pathnamed?from=navigate')">navigate</button>
  <button id="public-refresh" @click="refresh">refresh</button>
  <button id="shallow-navigate" @click="navigate('/pathname?filter=a', { shallow: true })">shallow</button>
</template>
