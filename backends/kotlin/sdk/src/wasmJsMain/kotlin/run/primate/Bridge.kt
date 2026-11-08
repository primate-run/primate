@file:OptIn(ExperimentalWasmJsInterop::class)

package run.primate.internal

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import run.primate.Request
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
          resolve(Wire.encode(binding.handler(Request(host))).toJsString())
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

  private fun register() {
    if (registered) return
    Route.clear()
    registerRoutes()
    registered = true
    registrations += 1
  }
}
