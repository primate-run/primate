package run.primate

import run.primate.internal.Wire
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class WireTest {
  @Test
  fun encodesAndDecodesOrdinaryValues() {
    val value =
      mapOf(
        "controls" to "\b\u000c\u0000\u001f",
        "nested" to listOf(true, null, mapOf("count" to 3)),
      )
    assertEquals(value, Wire.decode(Wire.encode(value)))
  }

  @Test
  fun rejectsUnsafeIntegers() {
    assertFailsWith<IllegalArgumentException> {
      Wire.encode(9_007_199_254_740_992L)
    }
    assertFailsWith<IllegalArgumentException> {
      Wire.encode(9_007_199_254_740_992UL)
    }
  }

  @Test
  fun preservesFiniteDoublesWrittenWithoutAnExponent() {
    listOf(
      "1000000000000000000" to 1e18,
      "100000000000000000000" to 1e20,
    ).forEach { (source, expected) ->
      val decoded = Wire.decodeObject("{\"large\":$source}")
      assertEquals(expected, decoded["large"])
      assertEquals(expected, Wire.decodeObject(Wire.encode(decoded))["large"])
    }
  }

  @Test
  fun rejectsUnsupportedMapKeys() {
    assertFailsWith<IllegalStateException> {
      Wire.encode(mapOf(1 to "value"))
    }
  }

  @Test
  fun encodesExplicitResponseTypes() {
    assertEquals(
      mapOf("__PRMT__" to "null"),
      Wire.decode(Wire.encode(Response.Null)),
    )
    assertEquals(
      mapOf(
        "__PRMT__" to "page",
        "props" to mapOf("id" to "ada"),
        "options" to mapOf("partial" to true),
      ),
      Wire.decode(
        Wire.encode(Response.Page(mapOf("id" to "ada"), mapOf("partial" to true))),
      ),
    )
    assertEquals(
      mapOf(
        "__PRMT__" to "binary",
        "body" to listOf(0, 127, 128, 255),
        "options" to emptyMap<String, Any?>(),
      ),
      Wire.decode(Wire.encode(Response.Binary(byteArrayOf(0, 127, -128, -1)))),
    )
    assertEquals(
      mapOf(
        "__PRMT__" to "text",
        "body" to "hello",
        "options" to mapOf("status" to 201),
      ),
      Wire.decode(Wire.encode(Response.Text("hello", mapOf("status" to 201)))),
    )
  }
}
