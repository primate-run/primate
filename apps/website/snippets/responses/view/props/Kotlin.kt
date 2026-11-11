package routes.view

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.View("Counter.jsx", mapOf("start" to 10)) }
}
