package routes.abort

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Abort(404, "Not Found") }
}
