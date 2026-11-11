package routes.response.page.other

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Page() }
}
