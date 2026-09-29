import route from "primate/route";

export default route({
  get: () => new Response("unreachable"),
});
