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
}
