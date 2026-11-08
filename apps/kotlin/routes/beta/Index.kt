package routes.beta

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { request ->
    if (request.query["error"] == "true") {
      Response.Error("Kotlin error", 422)
    } else {
      Response.Redirect("/alpha", 307)
    }
  }
}
