import route from "primate/route";

export default route.hook((request, next) => {
  request.context.set("foo", "outer");
  return next(request);
});
