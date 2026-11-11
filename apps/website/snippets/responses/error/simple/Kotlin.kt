package routes.error

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Error("Not Found", 404) }
}
