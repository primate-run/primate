<script>
  import route from "@/routes/route-client/path/[name]";
  let result = $state(null);
  const { name } = $props();
  let local_name = $state(name);

  async function send() {
    const response = await route.post({ path: { name } });
    result = await response.json();
  }
</script>

<button onclick={send}>Send</button>
<span id="local-name">{local_name}</span>
<a id="same-route" href="/route-client/path/bar">next</a>
{#if result !== null}
  <span id="result">{JSON.stringify(result)}</span>
{/if}
