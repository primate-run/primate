@file:OptIn(ExperimentalWasmJsInterop::class)

package run.primate.internal

import kotlin.js.JsAny
import kotlin.js.Promise

external interface HostRequest : JsAny {
  val method: String
  val pathname: String
  val url: String

  fun query(name: String): String?

  fun path(name: String): String?

  fun headers(name: String): String?

  fun cookies(name: String): String?

  fun bodyText(): Promise<JsString>

  val session: HostSession
}

external interface HostSession : JsAny {
  fun get(): Promise<JsString>

  fun tryGet(): Promise<JsString?>

  fun create(value: String): Promise<JsAny?>

  fun set(value: String): Promise<JsAny?>

  fun destroy(): Promise<JsAny?>
}
