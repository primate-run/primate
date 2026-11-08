package routes.throwing

import kotlinx.coroutines.delay
import run.primate.Route

fun main() {
  Route.get {
    delay(10)
    error("continuation failed")
  }
}
