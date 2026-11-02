import route from "primate/route";

export default route.hook(async (request, next) => {
  request.set("route-hook", request.headers.get("x-request-id"));
  return await next(request);
});
