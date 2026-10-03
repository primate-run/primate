import RequestBody from "#request/RequestBody";
import http from "@rcompat/http";
import test from "@rcompat/test";

function body(value: string) {
  return new RequestBody(new Request("http://localhost/form", {
    body: value,
    headers: {
      "Content-Type": http.MIME.APPLICATION_X_WWW_FORM_URLENCODED,
    },
    method: "POST",
  }));
}

test.case("formEntries preserves repeated fields and order", async assert => {
  const entries = await body("c=1&d=3&c=2").formEntries();

  assert(entries).equals([
    ["c", "1"],
    ["d", "3"],
    ["c", "2"],
  ]);
});

test.case("form retains the last repeated field", async assert => {
  const form = await body("c=1&d=3&c=2").form();

  assert(form).equals({ c: "2", d: "3" });
});
