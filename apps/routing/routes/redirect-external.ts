import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    return response.redirect("http://127.0.0.1:1/static", {
      allowExternal: true,
    });
  },
});
