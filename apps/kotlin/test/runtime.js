import assert from "@rcompat/assert";
import is from "@rcompat/is";
import runtime from "@rcompat/runtime";

function equal(actual, expected, message = "values differ") {
  assert.true(Object.is(actual, expected), new Error(message));
}

function deepEqual(actual, expected) {
  equal(JSON.stringify(actual), JSON.stringify(expected), "objects differ");
}

async function rejects(promise, pattern) {
  try {
    await promise;
  } catch (error) {
    assert.true(pattern.test(assert.error(error).message));
    return;
  }
  throw new Error("promise did not reject");
}

const modulePath = assert.string(
  runtime.args[0],
  new Error("generated module path is required"),
);

const started = globalThis.performance.now();
const moduleURL = new URL(modulePath, runtime.cwd().toURL());
const kotlin = await import(moduleURL.href);
const initialized = globalThis.performance.now() - started;

equal(kotlin.bootstrapCount(), 1);
deepEqual(JSON.parse(kotlin.registry("/methods")), [
  { method: "GET", contentType: null },
  { method: "POST", contentType: "application/json" },
  { method: "PUT", contentType: "text/plain" },
  { method: "DELETE", contentType: null },
  { method: "HEAD", contentType: null },
  { method: "CONNECT", contentType: null },
  { method: "OPTIONS", contentType: null },
  { method: "TRACE", contentType: null },
  { method: "PATCH", contentType: "text/plain" },
]);

function delayed(callback) {
  return new Promise((resolve, reject) => {
    globalThis.setTimeout(() => {
      try {
        resolve(callback());
      } catch (error) {
        reject(error);
      }
    }, 10);
  });
}

function host(path, scope, state = { value: null }) {
  return {
    cookies(name) {
      return name === "Token" ? "upper" : name === "token" ? "lower" : null;
    },
    headers(name) {
      return name.toLowerCase() === "x-probe" ? "header" : null;
    },
    method: "GET",
    path(name) {
      return name.toLowerCase() === "id" ? path.split("/").at(-1) : null;
    },
    pathname: path,
    query(name) {
      if (name === "scope") return scope;
      if (name.toLowerCase() === "mixed") return "query";
      return name === "value" ? `query-${scope}` : null;
    },
    url: `https://example.test${path}`,
    bodyText() {
      return delayed(() => `body-${scope}`);
    },
    session: {
      get: () => delayed(() => {
        if (is.null(state.value)) throw new Error("missing session");
        return state.value;
      }),
      tryGet: () => delayed(() => state.value),
      create: value => delayed(() => { state.value = value; }),
      set: value => delayed(() => {
        if (!("value" in JSON.parse(value))) {
          throw new Error("invalid session value");
        }
        state.value = value;
      }),
      destroy: () => delayed(() => { state.value = null; }),
    },
  };
}

const alphaPromise = kotlin.dispatch(
  "GET",
  "/alpha",
  host("/alpha", "A"),
);
let alphaSettled = false;
alphaPromise.finally(() => { alphaSettled = true; });
await Promise.resolve();
equal(alphaSettled, false, "dispatch settled before delayed host work");
deepEqual(JSON.parse(await alphaPromise), {
  body: "body-A",
  path: "/alpha",
  query: "query-A",
  scope: "A",
});

deepEqual(JSON.parse(await kotlin.dispatch(
  "GET",
  "/beta",
  host("/beta", "B"),
)), {
  __PRMT__: "redirect",
  location: "/alpha",
  status: 307,
});
equal(
  await kotlin.dispatch("GET", "/async", host("/async", "A")),
  '"delayed-A"',
);
equal(
  await kotlin.dispatch("POST", "/post", host("/post", "P")),
  '"body-P"',
);
equal(
  await kotlin.dispatch(
    "GET",
    "/dynamic/[id]",
    host("/dynamic/value", "D"),
  ),
  '{"cookieLower":"lower","cookieMissing":null,"cookieUpper":"upper",'
    + '"header":"header","headerMissing":null,"id":"value",'
    + '"pathMissing":null,"pathname":"/dynamic/value","query":"query",'
    + '"queryMissing":null}',
);
for (const method of [
  "POST",
  "PUT",
  "DELETE",
  "HEAD",
  "CONNECT",
  "OPTIONS",
  "TRACE",
  "PATCH",
]) {
  equal(
    await kotlin.dispatch(
      method,
      "/methods",
      host("/methods", method),
    ),
    JSON.stringify(method),
  );
}
await rejects(
  kotlin.dispatch("GET", "/reject", host("/reject", "R")),
  /missing session/,
);
const failingSSE = JSON.parse(await kotlin.dispatch(
  "GET", "/response/sse", host("/response/sse", "throwing"),
));
equal(failingSSE.__PRMT__, "sse");
const source = { close() {}, send() {}, sendEvent() {} };
kotlin.sseStart(failingSSE.id, source);
let cleanupError;
try {
  kotlin.sseClose(failingSSE.id);
} catch (error) {
  cleanupError = error;
}
assert.true(/SSE cleanup failed/.test(String(cleanupError)));
kotlin.sseClose(failingSSE.id);
deepEqual(JSON.parse(await kotlin.dispatch(
  "GET", "/response/sse",
  {
    ...host("/response/sse", "throwing"),
    query: name => name === "probe" ? "1" : name === "scope"
      ? "throwing" : null,
  },
)), { cleanups: 1 });
let missingHandleError;
try {
  kotlin.sseStart(failingSSE.id, source);
} catch (error) {
  missingHandleError = error;
}
assert.true(/unknown SSE handle/.test(String(missingHandleError)));
await rejects(
  kotlin.dispatch(
    "GET",
    "/throwing",
    host("/throwing", "T"),
  ),
  /continuation failed/,
);

const stateA = { value: "before-A" };
const stateB = { value: "before-B" };
const [sessionA, sessionB] = await Promise.all([
  kotlin.dispatch(
    "GET",
    "/session",
    host("/session", "A", stateA),
  ),
  kotlin.dispatch(
    "GET",
    "/session",
    host("/session", "B", stateB),
  ),
]);
deepEqual(JSON.parse(sessionA), {
  data: { value: "A" },
  scope: "A",
});
deepEqual(JSON.parse(sessionB), {
  data: { value: "B" },
  scope: "B",
});
equal(stateA.value, '{"value":"A"}');
equal(stateB.value, '{"value":"B"}');

const memory = runtime.memoryUsage()?.rss ?? null;
globalThis.console.log(JSON.stringify({
  initialized_ms: initialized,
  rss_bytes: memory,
}));
