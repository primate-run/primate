import http from "@rcompat/http";
import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    return response.redirect("/login", http.Status.SEE_OTHER);
  },
  post() {
    return response.redirect("/login");
  },
});
