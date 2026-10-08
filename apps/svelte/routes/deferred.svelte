<script lang="ts">
  import route from "./deferred";

  const { later }: typeof route.get.Page = $props();
</script>

<main>
  {#await later}
    <p id="deferred-pending">loading</p>
  {:then value}
    <p id="deferred-ready">{value}</p>
  {:catch error}
    <p id="deferred-error">{error.message}</p>
  {/await}
</main>
