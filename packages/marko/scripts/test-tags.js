import assert from "node:assert/strict";

const { Field, Form } = await import("@primate/marko/tags");

assert.equal(typeof Field.render, "function");
assert.equal(typeof Form.render, "function");
