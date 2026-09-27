export default function Index() {
  return <>
    <h1 id="a/b.txt">Hello</h1>
    <a id="pathname" href="/pathname">pathname</a>
    <a id="encoded-hash" href="#a%2Fb.txt">encoded hash</a>
    <a id="missing-hash" href="#missing">missing hash</a>
    <a id="malformed-hash" href="#%ZZ">malformed hash</a>
    <a id="top-hash" href="#top">top hash</a>
    <a id="route-missing-hash" href="/hash#missing">route missing hash</a>
  </>;
}
