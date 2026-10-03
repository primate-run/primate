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

  assert(extracted.body).equals(body);
  assert(extracted.head.includes(
    '<title data-primate-marko-head="ssr">Page</title>',
  )).true();
  assert(extracted.head.includes(
    '<meta data-primate-marko-head="ssr" name="description"',
  )).true();
  assert(extracted.head.includes(
    '<script data-primate-marko-head="ssr">const example = "<meta>";</script>',
  )).true();
});

test.case("script text cannot terminate the head template", assert => {
  const body = `<template data-primate-marko-head>
    <script>const end = "</template>";</script>
    <meta name="description" content="ok">
  </template>`;
  const extracted = extract_head(body);

  assert(extracted.head.includes(
    '<script data-primate-marko-head="ssr">'
      + 'const end = "</template>";</script>',
  )).true();
  assert(extracted.head.includes(
    '<meta data-primate-marko-head="ssr" name="description" content="ok">',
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
