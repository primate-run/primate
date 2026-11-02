import route from "primate/route";

export default route({
  get() {
    return new Response("direct", {
      headers: { "x-direct": "yes" },
      status: 201,
    });
  },
});
