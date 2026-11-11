package routes.text

import run.primate.Response
import run.primate.Route

fun main() {
  Route.post { Response.Text("Hello from Kotlin!", mapOf("status" to 201)) }
}
