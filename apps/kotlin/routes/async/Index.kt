package routes.async

import kotlinx.coroutines.delay
import run.primate.Route

fun main() {
  Route.get { request ->
    val scope = request.query["scope"] ?: "none"
    delay(10)
    check(request.query["scope"] == scope) { "request context crossed" }
    "delayed-$scope"
  }
}
