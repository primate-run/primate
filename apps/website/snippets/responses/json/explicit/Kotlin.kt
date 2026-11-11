package routes.json

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Json(mapOf("ok" to true), mapOf("status" to 201)) }
}
