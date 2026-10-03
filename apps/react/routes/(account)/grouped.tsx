import "../../client/grouped.css";

export const GROUP_CHUNK_MARKER = "VIRTUAL_GROUP_CHUNK_MARKER";

export default function Grouped() {
  return <main id="virtual-group-page">
    {GROUP_CHUNK_MARKER}
    <a id="virtual-group-next" href="/grouped-next">next</a>
  </main>;
}
