export default function Index() {
  return <>
    <h1 id="a/b.txt">Hello</h1>
    <a id="pathname" href="/pathname">pathname</a>
    <a id="virtual-group" href="/grouped">virtual group</a>
    <a id="encoded-hash" href="#a%2Fb.txt">encoded hash</a>
    <a id="missing-hash" href="#missing">missing hash</a>
    <a id="malformed-hash" href="#%ZZ">malformed hash</a>
    <a id="top-hash" href="#top">top hash</a>
    <a id="route-missing-hash" href="/hash#missing">route missing hash</a>
    <a id="hash-b" href="#b">hash b</a>
    <a id="hash-c" href="#c">hash c</a>
    <a id="window-hash-b" href="#window-b">window hash b</a>
    <a id="window-hash-c" href="#window-c">window hash c</a>
    <h2 id="window-b">Window B</h2>
    <h2 id="window-c">Window C</h2>
    <div id="hash-scroll" style={{ height: "100px", overflow: "auto" }}>
      <h2 id="b">B</h2>
      <div style={{ height: "200px" }} />
      <h2 id="c">C</h2>
    </div>
  </>;
}
