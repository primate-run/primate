export default (depth: number) => {
  const n = depth;
  const body = Array.from({ length: n }, (_, i) => i - 1)
    .reduceRight((child, _, i) => `
      {#if is.defined(p.views[${i + 1}])}
        <svelte:component this={p.views[${i}]} {...p.props[${i}]}>
          ${child}
        </svelte:component>
      {:else}
        {#key p.request.url.pathname + p.request.url.search}
          <svelte:component this={p.views[${i}]} {...p.props[${i}]}/>
        {/key}
      {/if}
    `, `{#key p.request.url.pathname + p.request.url.search}
      <svelte:component this={p.views[${n}]} {...p.props[${n}]}/>
    {/key}`);

  return `
    <script>
      import { afterUpdate, setContext } from "svelte";
      import context_name from "@primate/svelte/context-name";
      import { request } from "@primate/svelte/app";
      import is from "@rcompat/is";

      export let p;

      setContext(context_name, p.context);

      function sync(next) {
        const { context, path, ...public_request } = next.request;
        request.set(public_request);
      }

      sync(p);

      afterUpdate(() => { sync(p); });
    </script>

    ${body}
  `;
};
