import Head from "@primate/react/Head";

const attribute = `hello" onload="globalThis.__head_injected__ = true">`
  + `<script id="attribute-injection">
  globalThis.__head_injected__ = true;
</script><meta content="`;
const title = `hello</title><script id="title-injection">
  globalThis.__head_injected__ = true;
</script><title>`;

export default function UnsafeHead() {
  return <>
    <Head>
      <title>{title}</title>
      <meta name="unsafe-description" content={attribute} />
    </Head>
    <h1>Safe head values</h1>
  </>;
}
