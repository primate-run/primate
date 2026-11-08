package routes.post

import run.primate.Route

fun main() {
  Route.post("text/plain") { request -> request.bodyText() }
}
