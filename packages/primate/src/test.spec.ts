import build from "@primate/core/build";
import runtime from "@rcompat/runtime";
import test from "@rcompat/test";
import test_app from "primate/test";

const root = await runtime.projectRoot(import.meta.dirname);
const fixture = root.join("test/fixtures/request");

function api_request(
  id: string,
  name = "Ada",
  origin = "https://example.test",
): [string, RequestInit] {
  return [`${origin}/api/${id}?tag=code`, {
    body: JSON.stringify({ name }),
    headers: {
      "content-type": "application/json",
      cookie: "session=abc",
      "x-request-id": id,
    },
    method: "POST",
  }];
}

test.case("public test app runs the request pipeline without a listener",
  async assert => {
    await using app = await test_app(fixture.path);

    const success = await app.request(...api_request("42"));
    assert(success.status).equals(200);
    assert(success.headers.get("x-handle-hook")).equals("yes");
    assert(await success.json()).equals({
      body: { name: "Ada" },
      cookie: "abc",
      header: "42",
      path: "42",
      query: "code",
      route_hook: "42",
      starts: 1,
    });

    const invalid = await app.request(
      "https://example.test/api/42?tag=code",
      {
        body: JSON.stringify({ name: 1 }),
        headers: {
          "content-type": "application/json",
          "x-request-id": "invalid",
        },
        method: "POST",
      },
    );
    assert(invalid.status).equals(400);

    const malformed = await app.request(
      "https://example.test/api/42?tag=code",
      {
        body: "{",
        headers: {
          "content-type": "application/json",
          "x-request-id": "malformed",
        },
        method: "POST",
      },
    );
    assert(malformed.status).equals(500);

    const direct = await app.request(new URL("https://example.test/response"));
    assert(direct.status).equals(201);
    assert(direct.headers.get("x-direct")).equals("yes");
    assert(await direct.text()).equals("direct");

    const aborted = await app.request(
      "https://example.test/abort",
    );
    assert(aborted.status).equals(409);
    assert(await aborted.text()).equals("expected");

    for (const path of ["throw", "handle-error"]) {
      const failed = await app.request(
        `https://example.test/${path}`,
      );
      assert(failed.status).equals(500);
    }

    const rolled_back = await app.request(
      "https://example.test/transaction/fail",
    );
    assert(rolled_back.status).equals(500);
    const after_rollback = await app.request(
      "https://example.test/transaction/count",
    );
    assert(after_rollback.status).equals(200);
    assert(await after_rollback.json()).equals({
      count: 0,
      errorPathCount: 0,
    });
  });

test.case("test apps isolate concurrent requests and lifecycle", async (
  assert,
) => {
  const first = await test_app(fixture.path);
  const second = await test_app(fixture.path);
  try {
    const responses = await Promise.all([
      first.request(...api_request("first")),
      first.request(...api_request("second")),
      second.request(...api_request("third")),
    ]);
    type Value = { path: string; route_hook: string; starts: number };
    const values = (await Promise.all(
      responses.map(response => response.json()),
    )) as Value[];
    assert(values.map(value => value.path)).equals([
      "first", "second", "third",
    ]);
    assert(values.map(value => value.route_hook)).equals([
      "first", "second", "third",
    ]);
    assert(values.map(value => value.starts)).equals([1, 1, 1]);

    await first.close();
    let message = "";
    try {
      await first.request(...api_request("closed"));
    } catch (error) {
      message = (error as Error).message;
    }
    assert(message).equals("Test application is closed");
  } finally {
    await first.close();
    await second.close();
  }

  const remains = (await fixture.files()).filter(file =>
    file.name.startsWith(".primate-test-"));
  assert(remains).equals([]);
});

test.case("in-process responses match representative served requests",
  async assert => {
    await using app = await test_app(fixture.path);
    const built = await build(fixture, { mode: "production" });
    const served = await built.serve();
    try {
      const local_api = await app.request(...api_request("parity"));
      const network_api = await fetch(...api_request(
        "parity",
        "Ada",
        served.url,
      ));
      assert(network_api.status).equals(local_api.status);
      assert(await network_api.text()).equals(await local_api.text());

      const local_static = await app.request(
        "https://example.test/review-proof.txt",
      );
      const network_static = await fetch(`${served.url}/review-proof.txt`);
      assert(network_static.status).equals(local_static.status);
      assert(network_static.headers.get("content-type"))
        .equals(local_static.headers.get("content-type"));
      const local_static_body = await local_static.text();
      assert(await network_static.text()).equals(local_static_body);
      assert(local_static.status).equals(200);
      assert(local_static_body).equals("asset parity proof\n");

      const malformed_init = {
        body: "{",
        headers: {
          "content-type": "application/json",
          "x-request-id": "malformed-parity",
        },
        method: "POST",
      };
      const local_malformed = await app.request(
        "https://example.test/api/42?tag=code",
        malformed_init,
      );
      const network_malformed = await fetch(new Request(
        `${served.url}/api/42?tag=code`,
        malformed_init,
      ));
      assert(network_malformed.status).equals(local_malformed.status);
      assert(await network_malformed.text())
        .equals(await local_malformed.text());

      for (const path of ["response", "abort", "throw", "handle-error"]) {
        const local = await app.request(
          `https://example.test/${path}`,
        );
        const network = await fetch(`${served.url}/${path}`);
        assert(network.status).equals(local.status);
        assert(await network.text()).equals(await local.text());
        assert(network.headers.get("x-handle-hook"))
          .equals(local.headers.get("x-handle-hook"));
      }
    } finally {
      served.stop();
      const output = fixture.join("build");
      if (await output.exists()) await output.remove({ recursive: true });
    }
  });
