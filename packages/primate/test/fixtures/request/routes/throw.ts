import route from "primate/route";

export default route({
  get() {
    throw new Error("unexpected");
  },
});
