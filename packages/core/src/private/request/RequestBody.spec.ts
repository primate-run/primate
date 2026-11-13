import RequestBody from "#request/RequestBody";
import body_patch from "#request/body-patch";
import E from "#errors";
import errors from "@rcompat/error";
import is from "@rcompat/is";
import http from "@rcompat/http";
import test from "@rcompat/test";
import p from "pema";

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

function streamed(mime: string, chunks: string[], declared?: string) {
  let pulls = 0;
  let cancelled = false;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks.at(pulls++);
      if (is.undefined(chunk)) controller.close();
      else controller.enqueue(encoder.encode(chunk));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const headers = new Headers({ "content-type": mime });
  if (is.defined(declared)) headers.set("content-length", declared);
  const request = new Request("http://localhost/", {
    body: stream, duplex: "half", headers, method: "POST",
  } as RequestInit);
  return {
    body: new RequestBody(request, undefined, { limit: 4, uploadLimit: 8 }),
    get cancelled() { return cancelled; },
    get pulls() { return pulls; },
  };
}

async function failure(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    return errors.CodeError.matches(error, E.Code.request_body_too_large);
  }
  return false;
}

test.case("body limits allow just-under and exact byte boundaries",
  async assert => {
    for (const value of ["abc", "abcd", "éé"]) {
      assert(await streamed("text/plain", [value]).body.text()).equals(value);
    }
    const upload = streamed("application/octet-stream", ["1234", "5678"]);
    assert((await upload.body.blob()).size).equals(8);
  });

test.case("counts undeclared and dishonest lengths and cancels overflow",
  async assert => {
    for (const declared of [undefined, "1", "invalid"]) {
      const input = streamed("text/plain", ["ab", "cde", "unread"], declared);
      assert(await failure(() => input.body.text())).true();
      assert(input.cancelled).true();
      assert(input.pulls).equals(2);
    }
    const unicode = streamed("text/plain", ["ééé"]);
    assert(await failure(() => unicode.body.text())).true();
  });

test.case("oversized declared length cancels before reading", async assert => {
  const input = streamed("text/plain", ["not read"], "5");
  assert(await failure(() => input.body.text())).true();
  assert(input.pulls).equals(0);
  assert(input.cancelled).true();
});

test.case("all buffered readers enforce limits before decoding or validation",
  async assert => {
    const cases = [
      ["application/json", (value: RequestBody) => value.json()],
      ["application/x-www-form-urlencoded",
        (value: RequestBody) => value.form()],
      ["application/x-www-form-urlencoded",
        (value: RequestBody) => value.formEntries()],
      ["multipart/form-data; boundary=bound",
        (value: RequestBody) => value.multipart()],
      ["application/octet-stream", (value: RequestBody) => value.blob()],
    ] as const;
    for (const [mime, read] of cases) {
      const input = streamed(mime, ["123456789", "not read"]);
      assert(await failure(() => read(input.body))).true();
      assert(input.cancelled).true();
      assert(input.pulls).equals(1);
    }
    const json = streamed("application/json", ['{"value":"too long"}']);
    const patched = json.body[body_patch]({
      contentType: "application/json",
      schema: p({ value: p.string.max(1) }),
    });
    assert(await failure(() => patched.json())).true();
  });

test.case("route limit overrides both body policies without requiring a schema",
  async assert => {
    const text = streamed("text/plain", ["123456"]);
    assert(await text.body[body_patch]({ limit: 6 }).text()).equals("123456");
    const upload = streamed("application/octet-stream", ["12345"]);
    assert(await failure(() => upload.body[body_patch]({ limit: 4 }).blob()))
      .true();
  });

test.case("bounded multipart keeps fields, files and their content type",
  async assert => {
    const form = new FormData();
    form.set("name", "Ada");
    form.set("file", new File(["hello"], "hello.txt", { type: "text/plain" }));
    const parsed = await new RequestBody(new Request("http://localhost/", {
      body: form, method: "POST",
    })).multipart();
    assert(parsed.form).equals({ name: "Ada" });
    assert(parsed.files.file.name).equals("hello.txt");
    assert(parsed.files.file.type.split(";")[0]).equals("text/plain");
    assert(await parsed.files.file.text()).equals("hello");
  });

test.case("many small chunks grow bounded storage without changing bytes",
  async assert => {
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 3000) controller.enqueue(new Uint8Array([97]));
        else controller.close();
      },
    });
    const request = new Request("http://localhost/", {
      body: stream, duplex: "half", method: "POST",
      headers: { "content-type": "text/plain" },
    } as RequestInit);
    const parsed = new RequestBody(request, { limit: 3000 });
    assert(await parsed.text()).equals("a".repeat(3000));
  });
