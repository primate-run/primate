<script setup lang="ts">
import client from "../../client/public-marker.ts";
</script>

<template>
  <main id="bundle-page" class="public-bundle-marker">
    <span id="bundle-marker">{{ client.marker }}</span>
    <a id="bundle-within" href="/bundle-public/next">within</a>
    <a id="bundle-cross" href="/bundle-protected">protected</a>
  </main>
</template>

<style>.public-bundle-marker { color: rgb(1, 2, 3); }</style>
