import route from "primate/route";

export default route({
  get() {
    // Keep the throw on this known line for the source-map integration test.
    throw new Error("private handler marker");
  },
});
