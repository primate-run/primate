import route from "primate/route";

const headers = new Headers([
  ["Set-Cookie", "first=one; Path=/"],
  ["Set-Cookie", "second=two; Path=/"],
]);

export default route({
  get() {
    return new Response("ok", { headers });
  },
});
