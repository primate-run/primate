@file:OptIn(ExperimentalWasmJsInterop::class)

package run.primate.internal

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import run.primate.Request
import run.primate.Response
import run.primate.Route
import kotlin.js.JsAny
import kotlin.js.JsException
import kotlin.js.Promise

private fun jsError(message: String): JsAny = js("new Error(message)")

class Bridge(
  private val registerRoutes: () -> Unit,
) {
  private var registered = false
  private var registrations = 0
  private var nextLiveId = 1
  private val live = mutableMapOf<Int, Response>()
  private val cleanups = mutableMapOf<Int, () -> Unit>()

  fun registry(path: String): String {
    register()
    return Wire.encode(
      Route.registry(path).map { metadata ->
        mapOf(
          "method" to metadata.method,
          "contentType" to metadata.contentType,
        )
      },
    )
  }

  fun bootstrapCount(): Int {
    register()
    return registrations
  }

  fun dispatch(
    method: String,
    path: String,
    host: HostRequest,
  ): Promise<JsString> {
    register()
    return Promise { resolve, reject ->
      val job = Job()
      CoroutineScope(Dispatchers.Default + job).launch {
        try {
          val binding = Route.binding(method, path)
          val result = binding.handler(Request(host))
          val encoded =
            if (result is Response.SSE || result is Response.WS) {
              val id = nextLiveId++
              live[id] = result
              if (result is Response.SSE) {
                "{\"__PRMT__\":\"sse\",\"id\":$id," +
                  "\"options\":${Wire.encode(result.options)}}"
              } else {
                "{\"__PRMT__\":\"ws\",\"id\":$id}"
              }
            } else {
              Wire.encode(result)
            }
          resolve(encoded.toJsString())
        } catch (error: JsException) {
          reject(error.thrownValue ?: jsError("JavaScript host rejected"))
        } catch (error: Throwable) {
          reject(jsError(error.message ?: "Kotlin route failed"))
        } finally {
          job.cancel()
        }
      }
    }
  }

  fun sseStart(
    id: Int,
    source: HostSSESource,
  ) {
    val response = live[id] as? Response.SSE ?: error("unknown SSE handle")
    val cleanup = response.body(Response.SSE.Source(source))
    if (cleanup != null) cleanups[id] = cleanup
  }

  fun sseClose(id: Int) {
    live.remove(id)
    cleanups.remove(id)?.invoke()
  }

  fun wsOpen(
    id: Int,
    socket: HostWebSocket,
  ) {
    val response = live[id] as? Response.WS ?: error("unknown WebSocket handle")
    response.actions.open?.invoke(Response.WS.Socket(socket))
  }

  fun wsMessage(
    id: Int,
    socket: HostWebSocket,
    message: String,
    binary: Boolean,
  ) {
    val response = live[id] as? Response.WS ?: error("unknown WebSocket handle")
    val value =
      if (binary) {
        val decoded =
          Wire.decode(message) as? List<*>
            ?: error("invalid binary WebSocket message")
        Response.WS.Message.Binary(
          decoded.map { (it as Number).toInt().toByte() }.toByteArray(),
        )
      } else {
        Response.WS.Message.Text(message)
      }
    response.actions.message?.invoke(Response.WS.Socket(socket), value)
  }

  fun wsClose(
    id: Int,
    socket: HostWebSocket,
    code: Int,
    reason: String,
  ) {
    val response = live.remove(id) as? Response.WS ?: return
    response.actions.close?.invoke(Response.WS.Socket(socket), code, reason)
  }

  fun wsDiscard(id: Int) {
    live.remove(id)
  }

  private fun register() {
    if (registered) return
    Route.clear()
    registerRoutes()
    registered = true
    registrations += 1
  }
}
