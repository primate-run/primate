package routes.session

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import run.primate.Route

private fun value(scope: String): Map<String, Any?> = mapOf("value" to scope)

fun main() {
  Route.get { request ->
    val action = request.query["action"] ?: "create"
    val scope = request.query["scope"] ?: "none"
    when (action) {
      "autocommit" -> {
        request.session.create(value(scope))
        delay(10)
        mapOf("data" to request.session.get(), "scope" to scope)
      }
      "create" -> {
        request.session.create(value(scope))
        delay(10)
        check(request.query["scope"] == scope) { "request context crossed" }
        val data = request.session.get()
        mapOf("data" to data, "scope" to scope)
      }
      "create-rollback" -> {
        request.session.create(value(scope))
        delay(10)
        mapOf("data" to request.session.get(), "scope" to scope)
      }
      "concurrent-create" -> {
        coroutineScope {
          awaitAll(
            async { request.session.create(value("$scope-first")) },
            async { request.session.create(value("$scope-second")) },
          )
        }
        "concurrent-$scope"
      }
      "read" -> {
        delay(10)
        val data = request.session.tryGet()
        mapOf("data" to data, "scope" to scope)
      }
      "set" -> {
        request.session.get()
        delay(10)
        request.session.set(value(scope))
        val data = request.session.get()
        mapOf("data" to data, "scope" to scope)
      }
      "set-rollback" -> {
        request.session.set(value(scope))
        delay(10)
        mapOf("data" to request.session.get(), "scope" to scope)
      }
      "destroy" -> {
        request.session.destroy()
        delay(10)
        mapOf("data" to request.session.tryGet(), "scope" to scope)
      }
      "replace" -> {
        request.session.destroy()
        delay(10)
        request.session.create(value(scope))
        mapOf("data" to request.session.get(), "scope" to scope)
      }
      "replace-rollback" -> {
        request.session.destroy()
        delay(10)
        request.session.create(value(scope))
        mapOf("data" to request.session.get(), "scope" to scope)
      }
      "create-destroy" -> {
        request.session.create(value(scope))
        delay(10)
        request.session.destroy()
        mapOf("data" to request.session.tryGet(), "scope" to scope)
      }
      "reject" -> {
        request.session.create(value(scope))
        delay(10)
        request.session.set(emptyMap())
      }
      "commit-reject" -> {
        delay(10)
        request.session.get()
      }
      "throw" -> {
        request.session.create(value(scope))
        delay(10)
        error("session continuation failed")
      }
      "commit-throw" -> {
        delay(10)
        error("session continuation failed after commit")
      }
      else -> error("unknown session action: $action")
    }
  }
}
