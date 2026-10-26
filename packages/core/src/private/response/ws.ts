import type ResponseFunction from "#response/ResponseFunction";
import type { Actions } from "@rcompat/http";

export default (actions: Actions): ResponseFunction<never> => (
  app,
  _,
  request,
) => app.upgrade(request.original, actions);
