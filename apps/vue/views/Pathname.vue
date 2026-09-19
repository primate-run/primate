<script setup lang="ts">
import { useRequest } from "app:vue";
import client from "primate/client";
const request = useRequest();
</script>

<template>
  <span id="pathname">{{ request.url.pathname }}</span>
  <a id="next" href="/pathnamed">next</a>
  <button id="public-navigate" @click="client.navigate('/pathnamed?from=navigate')">navigate</button>
</template>
