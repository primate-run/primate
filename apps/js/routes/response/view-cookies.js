import response from "primate/response";
import route from "primate/route";

const headers = new Headers([
  ["Set-Cookie", "first=one; Path=/"],
  ["Set-Cookie", "second=two; Path=/"],
]);

export default route({
  get() {
    return response.view("index.svelte", { hello: "world" }, { headers });
  },
});
