<script lang="ts">
  function fail() {
    // Keep the throw on this known line for the source-map integration test.
    throw new Error("private SSR marker");
  }
</script>

{fail()}
