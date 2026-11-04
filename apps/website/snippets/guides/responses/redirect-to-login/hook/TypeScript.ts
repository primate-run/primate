import session from "@/config/session";
import response from "primate/response";
import route from "primate/route";

export default route.hook(async (request, next) => {
  // if at login page or session exists, pass through
  if (request.url.pathname === "/login"
    || await session.try() !== undefined) {
    return await next(request);
  }

  return response.redirect(`/login?next=${request.target}`);
});
