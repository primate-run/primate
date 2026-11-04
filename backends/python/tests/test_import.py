import importlib
import sys
import types
import unittest

sys.modules["js"] = types.SimpleNamespace(Array=object(), Object=object())

primate = importlib.import_module("primate")


class ImportTest(unittest.TestCase):
  def test_version(self):
    self.assertEqual(primate.__version__, "0.6.2")

  def test_public_exports(self):
    self.assertEqual(
      set(primate.__all__),
      {
        "I18N",
        "Readable",
        "Request",
        "Response",
        "Route",
        "Session",
        "URL",
        "UploadedFile",
        "pema",
      },
    )
