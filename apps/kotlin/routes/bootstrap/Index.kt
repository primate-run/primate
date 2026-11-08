package routes.bootstrap

import run.primate.Route
import run.primate.generated.bootstrapCount

fun main() {
  Route.get { mapOf("count" to bootstrapCount()) }
}
