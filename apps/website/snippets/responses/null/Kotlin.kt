package routes.null_response

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Null }
}
