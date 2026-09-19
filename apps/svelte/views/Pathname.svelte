<script lang="ts">
  import { request } from "app:svelte";
  import client from "primate/client";
</script>

<span id="pathname">{$request.url.pathname}</span>
<a id="next" href="/pathnamed">next</a>
<button id="public-navigate" onclick={() => client.navigate("/pathnamed?from=navigate")}>navigate</button>
