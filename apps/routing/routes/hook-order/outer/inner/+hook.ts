import route from "primate/route";

export default route.hook((request, next) => {
  request.context.set<string>("foo", foo => foo + "inner");
  return next(request);
});
