package routes.methods

import run.primate.Route

private val jsonType = "application/json"

private fun textType(): String = "text/plain"

fun main() {
  // Registration metadata must come from execution, not source formatting.
  Route.get {
    Route.registry("/methods").map { metadata ->
      mapOf(
        "contentType" to metadata.contentType,
        "method" to metadata.method,
      )
    }
  }
  Route.post(jsonType) { "POST" }
  Route.put(
    textType(),
  ) { "PUT" }
  Route.delete { "DELETE" }
  Route.head { "HEAD" }
  Route.connect { "CONNECT" }
  Route.options { "OPTIONS" }
  Route.trace { "TRACE" }
  Route.patch(textType()) { "PATCH" }
}
