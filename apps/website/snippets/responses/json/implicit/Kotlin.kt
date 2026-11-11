package routes.json

import run.primate.Route

fun main() {
  Route.get { listOf(mapOf("name" to "Donald"), mapOf("name" to "John")) }
}
