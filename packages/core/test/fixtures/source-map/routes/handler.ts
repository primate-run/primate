import route from "primate/route";
import marker from "external-marker";
export default route({
  get() {
    // Keep the throw on this known line for the source-map integration test.
    throw new Error(marker);
  },
});
