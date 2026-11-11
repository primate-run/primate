package routes.redirect

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Redirect("/login", 303) }
}
