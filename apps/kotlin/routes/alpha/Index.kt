package routes.alpha

import run.primate.Route

fun main() {
  Route.get { request ->
    val query = request.query["value"]
    if (request.query["controls"] == "true" && query != null) {
      return@get mapOf(query to mapOf("value" to query))
    }
    mapOf(
      "body" to request.bodyText(),
      "path" to request.pathname,
      "query" to query,
      "scope" to request.query["scope"],
    )
  }
}
