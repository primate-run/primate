import unittest

from primate import Response


class ResponseTest(unittest.TestCase):
  def test_explicit_response_descriptors(self):
    self.assertEqual(Response.abort({"status": 418})["__PRMT__"], "abort")
    self.assertEqual(Response.binary(b"bytes")["__PRMT__"], "binary")
    self.assertEqual(Response.json({"ok": True})["__PRMT__"], "json")
    self.assertEqual(Response.null()["__PRMT__"], "null")
    self.assertEqual(Response.text("text")["__PRMT__"], "text")

  def test_page_descriptor_defaults_and_props(self):
    self.assertEqual(
      Response.page(),
      {"__PRMT__": "page", "props": {}, "options": {}},
    )
    self.assertEqual(
      Response.page({"id": "ada"}, {"partial": True}),
      {
        "__PRMT__": "page",
        "props": {"id": "ada"},
        "options": {"partial": True},
      },
    )

  def test_live_response_descriptors_keep_callbacks(self):
    def stream(source):
      return None

    def message(socket, value):
      return None

    self.assertIs(Response.sse(stream)["body"], stream)
    self.assertIs(
      Response.ws({"message": message})["actions"]["message"], message
    )
