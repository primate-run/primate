package routes.dynamic

import run.primate.Route

fun main() {
  Route.get { request ->
    mapOf(
      "cookieLower" to request.cookies["token"],
      "cookieMissing" to request.cookies["missing"],
      "cookieUpper" to request.cookies["Token"],
      "header" to request.headers["X-PrObE"],
      "headerMissing" to request.headers["missing"],
      "id" to request.path["ID"],
      "pathMissing" to request.path["missing"],
      "pathname" to request.pathname,
      "query" to request.query["MiXeD"],
      "queryMissing" to request.query["missing"],
    )
  }
}
