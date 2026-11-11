package routes.error

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Error("Internal Server Error", 500) }
}
