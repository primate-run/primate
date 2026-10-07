import respond from "#response/respond";
import http from "@rcompat/http";
import test from "@rcompat/test";

const app = {
  respond(body: any, { headers = {}, status = http.Status.OK } = {}) {
    return new Response(body, {
      headers: new Headers(headers),
      status,
    });
  },
};

const url = "https://primate.run/";

test.case("guess URL", async assert => {
  const request = { headers: { try: () => undefined }, url: new URL(url) };
  const response = await (respond(new URL(url)) as any)(
    app,
    undefined,
    request,
  )!;
  // assert(await response.text()).null();
  assert(response.status).equals(http.Status.FOUND);
  assert(response.headers.get("location")).equals(url);
});
