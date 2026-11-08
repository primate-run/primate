@file:OptIn(ExperimentalWasmJsInterop::class)

package run.primate

import kotlinx.coroutines.await
import run.primate.internal.HostRequest

class RequestBag internal constructor(
  private val lookup: (String) -> String?,
) {
  operator fun get(name: String): String? = lookup(name)
}

class Request constructor(
  private val host: HostRequest,
) {
  val method: String get() = host.method
  val pathname: String get() = host.pathname
  val url: String get() = host.url
  val query = RequestBag { host.query(it) }
  val path = RequestBag { host.path(it) }
  val headers = RequestBag { host.headers(it) }
  val cookies = RequestBag { host.cookies(it) }
  val session: Session = Session(host.session)

  suspend fun bodyText(): String = host.bodyText().await().toString()
}
