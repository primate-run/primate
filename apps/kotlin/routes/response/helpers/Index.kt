package routes.response.helpers

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { request ->
    when (request.query["type"]) {
      "abort" -> Response.Abort(418, "teapot")
      "binary" -> Response.Binary(byteArrayOf(0, 127, -128, -1))
      "json" -> Response.Json(mapOf("ok" to true), mapOf("status" to 201))
      "null" -> Response.Null
      else -> Response.Text("created", mapOf("status" to 202))
    }
  }
}
