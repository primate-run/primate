import errors from "#errors";
import page from "#response/page";
import test from "@rcompat/test";

test.case("page preserves context and missing-page diagnostics", assert => {
  const serve = page({ id: "ada" });
  assert(() => serve({} as never, {}, {} as never))
    .throws(errors.Code.response_page_context_missing);

  const app = {
    page(route: string) { throw errors.response_page_missing(route); },
  };
  assert(() => serve(app as never, { route: "response/page/missing" },
    {} as never)).throws(errors.Code.response_page_missing);
});
