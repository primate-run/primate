import HeadContext from "#context/head";
import Head from "#Head/default";
import init from "#init";
import type { Dict } from "@rcompat/type";
import test from "@rcompat/test";
import is from "@rcompat/is";
import React, { type FunctionComponent, type ReactElement } from "react";

type Props = {
  push_heads: (heads: ReactElement[]) => void;
};

async function render_head(...children: ReactElement[]) {
  const View = (({ push_heads }: Props) =>
    React.createElement(
      HeadContext.Provider,
      { value: push_heads },
      React.createElement(Head, { children }),
    )) as FunctionComponent<Dict>;
  const rendered = await init.render!(View, {}, {
    csr: true,
    partition: "default",
  });
  return rendered.head ?? "";
}

test.case("escapes server-rendered head attributes", async assert => {
  const payload = `hello" onload="globalThis.pwned=1"><script>
    globalThis.pwned=1
  </script><meta content="`;
  const head = await render_head(React.createElement("meta", {
    name: "description",
    content: payload,
  }));

  assert((head.match(/<meta\b/gu) ?? []).length).equals(1);
  assert(head.includes("<script")).false();
  assert(head.includes(" onload=\"")).false();
  assert(head.includes(`content="${payload}"`)).false();
  assert(head.includes("&quot;&gt;&lt;script&gt;")).true();
  assert(head.includes("data-rh=\"ssr\"")).true();
});

test.case("escapes server-rendered title text", async assert => {
  const payload = "hello</title><script>globalThis.pwned=1</script><title>";
  const head = await render_head(React.createElement("title", {}, payload));

  assert((head.match(/<title\b/gu) ?? []).length).equals(1);
  assert(head.includes("<script")).false();
  assert(head.includes("&lt;/title&gt;&lt;script&gt;")).true();
});

test.case("preserves React attribute serialization", async assert => {
  const head = await render_head(React.createElement("meta", {
    content: "Tom & Jerry's <news>",
    hidden: false,
  }));

  assert(head.includes("Tom &amp; Jerry&#x27;s &lt;news&gt;")).true();
  assert(head.includes("hidden=")).false();
});

test.case("retains head element validation", async assert => {
  let error: unknown;
  try {
    await render_head(React.createElement("div"));
  } catch (caught) {
    error = caught;
  }
  assert(is.error(error)).true();
  if (!is.error(error)) return;
  assert(error.message.includes("Head may only contain")).true();
});

test.case("retains the single title constraint", async assert => {
  let error: unknown;
  try {
    await render_head(
      React.createElement("title", {}, "one"),
      React.createElement("title", {}, "two"),
    );
  } catch (caught) {
    error = caught;
  }
  assert(is.error(error)).true();
  if (!is.error(error)) return;
  assert(error.message.includes("May only contain one <title>")).true();
});
