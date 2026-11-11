package run.primate

import run.primate.internal.HostSSESource
import run.primate.internal.HostWebSocket
import run.primate.internal.Wire

typealias ResponseOptions = Map<String, Any?>

sealed interface Response {
  data class Abort(
    val status: Int,
    val body: String? = null,
    val headers: Map<String, String> = emptyMap(),
  ) : Response

  data class Binary(
    val body: ByteArray,
    val options: ResponseOptions = emptyMap(),
  ) : Response

  data class Error(
    val body: String = "Internal Server Error",
    val status: Int = 500,
    val template: String? = null,
  ) : Response

  data class Json(
    val body: Any?,
    val options: ResponseOptions = emptyMap(),
  ) : Response

  data object Null : Response

  data class Page(
    val props: Map<String, Any?> = emptyMap(),
    val options: ResponseOptions = emptyMap(),
  ) : Response

  data class Redirect(
    val location: String,
    val status: Int = 302,
  ) : Response

  data class View(
    val name: String,
    val props: Map<String, Any?> = emptyMap(),
  ) : Response

  data class Text(
    val body: String,
    val options: ResponseOptions = emptyMap(),
  ) : Response

  class SSE(
    val body: (Source) -> (() -> Unit)?,
    val options: ResponseOptions = emptyMap(),
  ) : Response {
    class Source internal constructor(
      private val host: HostSSESource,
    ) {
      fun close() = host.close()

      fun send(data: Any?) = host.send(Wire.encode(data))

      fun send(
        name: String,
        data: Any?,
      ) = host.sendEvent(name, Wire.encode(data))
    }
  }

  class WS(
    val actions: Actions,
  ) : Response {
    class Socket internal constructor(
      private val host: HostWebSocket,
    ) {
      val bufferedAmount: Int? get() = host.bufferedAmount
      val protocol: String? get() = host.protocol
      val readyState: Int get() = host.readyState

      fun close(
        code: Int = 1000,
        reason: String = "",
      ) = host.close(code, reason)

      fun send(data: String) = host.sendText(data)

      fun send(data: ByteArray) = host.sendBinary(Wire.encode(data))
    }

    sealed interface Message {
      data class Text(
        val value: String,
      ) : Message

      data class Binary(
        val value: ByteArray,
      ) : Message
    }

    data class Actions(
      val close: ((Socket, Int, String) -> Unit)? = null,
      val message: ((Socket, Message) -> Unit)? = null,
      val open: ((Socket) -> Unit)? = null,
    )
  }
}
