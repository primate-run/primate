<script lang="ts">
  import { request } from "app:svelte";
  import client from "primate/client";
</script>

<span id="pathname">{$request.url.pathname}</span>
<span id="query">{$request.query.filter ?? ""}</span>
<a id="next" href="/pathnamed">next</a>
<button id="public-navigate" onclick={() => client.navigate("/pathnamed?from=navigate")}>navigate</button>
<button id="shallow-navigate" onclick={() =>
  client.navigate("/pathname?filter=a", { shallow: true })
}>shallow</button>
