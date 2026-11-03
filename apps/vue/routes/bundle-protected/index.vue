<script setup lang="ts">
import client from "../../client/protected-marker.ts";
</script>

<template>
  <main id="bundle-page" class="protected-bundle-marker">
    <span id="bundle-marker">{{ client.marker }}</span>
    <a id="bundle-cross" href="/bundle-public">public</a>
  </main>
</template>

<style>.protected-bundle-marker { color: rgb(4, 5, 6); }</style>
