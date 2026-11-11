package run.primate.internal

import run.primate.Response

internal object Wire {
  fun encode(value: Any?): String =
    when (value) {
      null -> "null"
      is String -> quote(value)
      is Boolean -> value.toString()
      is Byte, is Short, is Int, is UByte, is UShort, is UInt -> value.toString()
      is Float -> finite(value.toDouble())
      is Double -> finite(value)
      is Long -> safeInteger(value)
      is ULong -> safeInteger(value)
      is Map<*, *> ->
        value.entries.joinToString(",", "{", "}") {
          val key = it.key as? String ?: error("map keys must be strings")
          "${quote(key)}:${encode(it.value)}"
        }
      is Iterable<*> -> value.joinToString(",", "[", "]") { encode(it) }
      is ByteArray -> value.joinToString(",", "[", "]") { it.toUByte().toString() }
      is Array<*> -> value.joinToString(",", "[", "]") { encode(it) }
      is Response.Abort ->
        "{\"__PRMT__\":\"abort\",\"status\":${value.status}," +
          "\"body\":${encode(value.body)},\"headers\":${encode(value.headers)}}"
      is Response.Binary ->
        "{\"__PRMT__\":\"binary\",\"body\":${encode(value.body)}," +
          "\"options\":${encode(value.options)}}"
      is Response.Redirect ->
        "{\"__PRMT__\":\"redirect\",\"location\":${quote(value.location)}," +
          "\"status\":${value.status}}"
      is Response.Error ->
        "{\"__PRMT__\":\"error\",\"body\":${quote(value.body)}," +
          "\"status\":${value.status},\"template\":${encode(value.template)}}"
      is Response.Json ->
        "{\"__PRMT__\":\"json\",\"body\":${encode(value.body)}," +
          "\"options\":${encode(value.options)}}"
      Response.Null -> "{\"__PRMT__\":\"null\"}"
      is Response.Page ->
        "{\"__PRMT__\":\"page\",\"props\":${encode(value.props)}," +
          "\"options\":${encode(value.options)}}"
      is Response.View ->
        "{\"__PRMT__\":\"view\",\"name\":${quote(value.name)}," +
          "\"props\":${encode(value.props)}}"
      is Response.Text ->
        "{\"__PRMT__\":\"text\",\"body\":${quote(value.body)}," +
          "\"options\":${encode(value.options)}}"
      is Response.SSE, is Response.WS ->
        error("live responses require a bridge handle")
      else -> error("unsupported response type: ${value::class.simpleName}")
    }

  fun decode(value: String): Any? = Parser(value).parse()

  fun decodeObject(value: String): Map<String, Any?> {
    val decoded = decode(value)
    require(decoded is Map<*, *>) { "session data must be a JSON object" }
    return decoded.entries.associate { (key, entryValue) ->
      require(key is String) { "session data keys must be strings" }
      key to entryValue
    }
  }

  private fun finite(value: Double): String {
    require(value.isFinite()) { "non-finite numbers are not JSON-safe" }
    return value.toString()
  }

  private fun safeInteger(value: Long): String {
    require(value in -9_007_199_254_740_991L..9_007_199_254_740_991L) {
      "Long is outside JavaScript's JSON-safe integer range"
    }
    return value.toString()
  }

  private fun safeInteger(value: ULong): String {
    require(value <= 9_007_199_254_740_991UL) {
      "ULong is outside JavaScript's JSON-safe integer range"
    }
    return value.toString()
  }

  private fun quote(value: String): String =
    buildString {
      append('"')
      value.forEach { character ->
        when (character) {
          '"' -> append("\\\"")
          '\\' -> append("\\\\")
          '\n' -> append("\\n")
          '\r' -> append("\\r")
          '\t' -> append("\\t")
          else -> {
            if (character.code < 0x20) {
              append("\\u")
              append(character.code.toString(16).padStart(4, '0'))
            } else {
              append(character)
            }
          }
        }
      }
      append('"')
    }

  private class Parser(
    private val source: String,
  ) {
    private var index = 0

    fun parse(): Any? {
      val value = value()
      whitespace()
      check(index == source.length) { "unexpected JSON content at $index" }
      return value
    }

    private fun value(): Any? {
      whitespace()
      check(index < source.length) { "unexpected end of JSON" }
      return when (source[index]) {
        '"' -> string()
        '{' -> objectValue()
        '[' -> arrayValue()
        't' -> literal("true", true)
        'f' -> literal("false", false)
        'n' -> literal("null", null)
        else -> number()
      }
    }

    private fun objectValue(): Map<String, Any?> {
      index += 1
      whitespace()
      if (take('}')) return emptyMap()
      val result = linkedMapOf<String, Any?>()
      while (true) {
        whitespace()
        val key = string()
        whitespace()
        expect(':')
        result[key] = value()
        whitespace()
        if (take('}')) return result
        expect(',')
      }
    }

    private fun arrayValue(): List<Any?> {
      index += 1
      whitespace()
      if (take(']')) return emptyList()
      val result = mutableListOf<Any?>()
      while (true) {
        result += value()
        whitespace()
        if (take(']')) return result
        expect(',')
      }
    }

    private fun string(): String {
      expect('"')
      return buildString {
        while (true) {
          check(index < source.length) { "unterminated JSON string" }
          when (val character = source[index++]) {
            '"' -> return@buildString
            '\\' -> append(escape())
            else -> {
              check(character.code >= 0x20) { "unescaped JSON control character" }
              append(character)
            }
          }
        }
      }
    }

    private fun escape(): Char {
      check(index < source.length) { "unterminated JSON escape" }
      return when (val character = source[index++]) {
        '"', '\\', '/' -> character
        'b' -> '\b'
        'f' -> '\u000c'
        'n' -> '\n'
        'r' -> '\r'
        't' -> '\t'
        'u' -> {
          check(index + 4 <= source.length) { "invalid JSON unicode escape" }
          source
            .substring(index, index + 4)
            .toInt(16)
            .toChar()
            .also { index += 4 }
        }
        else -> error("invalid JSON escape: $character")
      }
    }

    private fun number(): Number {
      val start = index
      if (take('-')) check(index < source.length) { "invalid JSON number" }
      if (take('0')) {
        // A leading zero is complete unless a fraction or exponent follows.
      } else {
        digits()
      }
      if (take('.')) digits()
      if (index < source.length && (source[index] == 'e' || source[index] == 'E')) {
        index += 1
        if (index < source.length && (source[index] == '+' || source[index] == '-')) {
          index += 1
        }
        digits()
      }
      val token = source.substring(start, index)
      return if (token.any { it == '.' || it == 'e' || it == 'E' }) {
        token.toDouble()
      } else {
        val long = token.toLongOrNull()
        if (long == null || long !in -9_007_199_254_740_991L..9_007_199_254_740_991L) {
          token.toDouble()
        } else if (long in Int.MIN_VALUE..Int.MAX_VALUE) {
          long.toInt()
        } else {
          long
        }
      }
    }

    private fun digits() {
      val start = index
      while (index < source.length && source[index].isDigit()) index += 1
      check(index > start) { "expected JSON digit at $index" }
    }

    private fun <T> literal(
      token: String,
      value: T,
    ): T {
      check(source.startsWith(token, index)) { "invalid JSON token at $index" }
      index += token.length
      return value
    }

    private fun whitespace() {
      while (index < source.length && source[index].isWhitespace()) index += 1
    }

    private fun take(character: Char): Boolean {
      if (index >= source.length || source[index] != character) return false
      index += 1
      return true
    }

    private fun expect(character: Char) {
      check(take(character)) { "expected '$character' at $index" }
    }
  }
}
