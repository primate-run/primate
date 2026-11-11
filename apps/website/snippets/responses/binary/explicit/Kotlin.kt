package routes.binary

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { Response.Binary(byteArrayOf(0, 127, -128, -1)) }
}
