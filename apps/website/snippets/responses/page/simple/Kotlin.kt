package routes.page

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Page(mapOf("name" to "Ada")) }
}
