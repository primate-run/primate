@file:OptIn(ExperimentalWasmJsInterop::class)

package run.primate

import kotlinx.coroutines.await
import run.primate.internal.HostSession
import run.primate.internal.Wire

typealias SessionData = Map<String, Any?>

class Session internal constructor(
  private val host: HostSession,
) {
  suspend fun get(): SessionData = Wire.decodeObject(host.get().await().toString())

  suspend fun tryGet(): SessionData? =
    host
      .tryGet()
      .await()
      ?.toString()
      ?.let(Wire::decodeObject)

  suspend fun create(value: SessionData) {
    host.create(Wire.encode(value)).await()
  }

  suspend fun set(value: SessionData) {
    host.set(Wire.encode(value)).await()
  }

  suspend fun destroy() {
    host.destroy().await()
  }
}
