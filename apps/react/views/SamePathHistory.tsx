import client from "@primate/react/client";

export default function SamePathHistory({ value }: { value: string }) {
  const form = client.form({ initial: {} });

  return <>
    <p id="same-path-value">{value}</p>
    <form method="post" id={form.id} onSubmit={form.submit}>
      <button type="submit">Next</button>
    </form>
  </>;
}
