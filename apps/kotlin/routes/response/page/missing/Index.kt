package routes.response.page.missing

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Page() }
}
