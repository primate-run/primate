<script setup lang="ts">
import { useRequest } from "app:vue";
import client from "primate/client";
const request = useRequest();
</script>

<template>
  <span id="pathname">{{ request.url.pathname }}</span>
  <span id="query">{{ request.query.filter ?? "" }}</span>
  <a id="next" href="/pathnamed">next</a>
  <button id="public-navigate" @click="client.navigate('/pathnamed?from=navigate')">navigate</button>
  <button id="shallow-navigate" @click="client.navigate('/pathname?filter=a', { shallow: true })">shallow</button>
</template>
