import response from "primate/response";
import route from "primate/route";

export default route({
  post: () => response.redirect("/bundle-protected"),
});
