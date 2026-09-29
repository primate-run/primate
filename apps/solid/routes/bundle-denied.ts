import route from "primate/route";

export default route({
  get: () => new Response("Denied", {
    headers: { "Content-Type": "text/html" },
    status: 401,
  }),
});
