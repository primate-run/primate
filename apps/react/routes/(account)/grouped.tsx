import "../../client/grouped.css";

const GROUP_CHUNK_MARKER = "VIRTUAL_GROUP_CHUNK_MARKER";

function Grouped() {
  return <main id="virtual-group-page">
    {GROUP_CHUNK_MARKER}
    <a id="virtual-group-next" href="/grouped-next">next</a>
  </main>;
}

export default Grouped;
