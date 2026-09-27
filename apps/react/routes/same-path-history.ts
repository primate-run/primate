import SamePathHistory from "@/views/SamePathHistory";
import response from "primate/response";
import route from "primate/route";

let requests = 0;

export default route({
  get() {
    const value = requests++ % 2 === 0 ? "A" : "B";
    return response.view(SamePathHistory, { value });
  },
  post() {
    return response.redirect("/same-path-history");
  },
});
