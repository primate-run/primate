import extract_head from "#head-server";
import test from "@rcompat/test";

test.case("extracts and marks declarative head elements", assert => {
  const body = `<main>page</main>
    <template data-primate-marko-head>
      <title>Page</title>
      <meta name="description" content="Description">
      <script>const example = "<meta>";</script>
    </template>`;
  const extracted = extract_head(body);

  assert(extracted.body).equals(
    `<main>page</main>
    <template data-primate-marko-head `
      + `data-primate-marko-head-ssr="ssr-0"></template>`,
  );
  assert(extracted.body.includes("<title>Page</title>")).false();
  assert(extracted.body.includes('name="description"')).false();
  assert(extracted.head.includes(
    '<title data-primate-marko-head="ssr-0">Page</title>',
  )).true();
  assert(extracted.head.includes(
    '<meta data-primate-marko-head="ssr-0" name="description"',
  )).true();
  assert(extracted.head.includes(
    '<script data-primate-marko-head="ssr-0">'
      + 'const example = "<meta>";</script>',
  )).true();
});

test.case("script text cannot terminate the head template", assert => {
  const body = `<template data-primate-marko-head>
    <script>const end = "</template>";</script>
    <meta name="description" content="ok">
  </template>`;
  const extracted = extract_head(body);

  assert(extracted.head.includes(
    '<script data-primate-marko-head="ssr-0">'
      + 'const end = "</template>";</script>',
  )).true();
  assert(extracted.head.includes(
    '<meta data-primate-marko-head="ssr-0" name="description" content="ok">',
  )).true();
  assert(extracted.body.includes("const end")).false();
});

test.case("keeps empty hydration anchors for separate head blocks", assert => {
  const body = `<template class="layout" data-primate-marko-head>
    <meta name="layout" content="yes">
  </template><main>page</main>
  <template data-primate-marko-head>
    <title>Page</title>
  </template>`;
  const extracted = extract_head(body);

  assert(extracted.body).equals(
    `<template class="layout" data-primate-marko-head `
      + `data-primate-marko-head-ssr="ssr-0"></template><main>page</main>
  <template data-primate-marko-head `
      + `data-primate-marko-head-ssr="ssr-1"></template>`,
  );
  assert(extracted.head.includes(
    '<meta data-primate-marko-head="ssr-0" name="layout" content="yes">',
  )).true();
  assert(extracted.head.includes(
    '<title data-primate-marko-head="ssr-1">Page</title>',
  )).true();
});

test.case("omits hydration markup when CSR is disabled", assert => {
  const body = `<template data-primate-marko-head>
    <title>Static</title>
    <meta name="description" content="Static page">
  </template><main>Static page</main>`;
  const extracted = extract_head(body, false);

  assert(extracted.body).equals("<main>Static page</main>");
  assert(extracted.head).equals(`
    <title>Static</title>
    <meta name="description" content="Static page">
  `);
  assert(extracted.head.includes("data-primate-marko-head")).false();
});

test.case("allows angle brackets in quoted head attributes", assert => {
  const body = `<template data-primate-marko-head>
    <title>Generics</title>
    <meta property="og:title" content="List<String> & Map<K, V>">
    <meta name="description" content='a > b'>
  </template>`;
  const extracted = extract_head(body);

  assert(extracted.head.includes(
    '<meta data-primate-marko-head="ssr-0" property="og:title" '
      + 'content="List<String> & Map<K, V>">',
  )).true();
  assert(extracted.head.includes(
    `<meta data-primate-marko-head="ssr-0" name="description" content='a > b'>`,
  )).true();
});

test.case("does not mark tag-like quoted attribute content", assert => {
  const body = `<template data-primate-marko-head>
    <meta name="description" content="before <meta name='nested'> after">
  </template>`;
  const extracted = extract_head(body);

  assert(extracted.head.includes(
    `content="before <meta name='nested'> after"`,
  )).true();
  assert(extracted.head.includes(
    `content="before <meta data-primate-marko-head`,
  )).false();
});

test.case("ignores quoted title-like attributes when counting titles",
  assert => {
    const body = `<template data-primate-marko-head>
      <title>Page</title><meta content="<title>not a title</title>">
    </template>`;
    const extracted = extract_head(body);

    assert(extracted.head.includes(
      'content="<title>not a title</title>"',
    )).true();
  });

test.case("ignores quote-like content in comments", assert => {
  const body = `<template data-primate-marko-head>
    <!-- " --> <title>Real</title>
  </template>`;
  const extracted = extract_head(body);

  assert(extracted.head.includes(
    '<title data-primate-marko-head="ssr-0">Real</title>',
  )).true();
});

test.case("ignores tag-like quoted script and style text", assert => {
  const body = `<template data-primate-marko-head>
    <script>const raw = '<broken "';</script>
    <style>/* <broken " */</style>
    <title>Real</title>
  </template>`;
  const extracted = extract_head(body);

  assert(extracted.head.includes(
    '<script data-primate-marko-head="ssr-0">',
  )).true();
  assert(extracted.head.includes(
    '<style data-primate-marko-head="ssr-0">',
  )).true();
  assert(extracted.head.includes(
    '<title data-primate-marko-head="ssr-0">Real</title>',
  )).true();
});

test.case("rejects invalid declarative head elements", assert => {
  const invalid = "<template data-primate-marko-head><div>bad</div></template>";
  assert(() => extract_head(invalid)).throws(Error);
  const text = "<template data-primate-marko-head>bad</template>";
  assert(() => extract_head(text)).throws(Error);
});

test.case("rejects multiple declarative titles", assert => {
  const invalid = `<template data-primate-marko-head>
    <title>one</title><title>two</title>
  </template>`;
  assert(() => extract_head(invalid)).throws(Error);
});
