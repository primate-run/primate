import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    return response.redirect("/redirect-cookie-target", {
      headers: { "Set-Cookie": "redirect_session=accepted; Path=/" },
    });
  },
});
