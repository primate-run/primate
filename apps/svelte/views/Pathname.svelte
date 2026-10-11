<script lang="ts">
  import { request } from "app:svelte";
  import navigate from "primate/navigate";

  const { revision } = $props<{ revision: number }>();
  const refresh = () => navigate.refresh().then(result => {
    document.documentElement.dataset.refresh = String(result);
  });
</script>

<span id="pathname">{$request.url.pathname}</span>
<span id="query">{$request.query.filter ?? ""}</span>
<span id="revision">{revision}</span>
<a id="next" href="/pathnamed">next</a>
<button id="public-navigate" onclick={() => navigate("/pathnamed?from=navigate")}>navigate</button>
<button id="public-refresh" onclick={refresh}>refresh</button>
<button id="shallow-navigate" onclick={() =>
  navigate("/pathname?filter=a", { shallow: true })
}>shallow</button>
