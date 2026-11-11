package routes.response.ws

import run.primate.Response
import run.primate.Route

private val closures = mutableMapOf<String, Int>()

fun main() {
  Route.get { request ->
    val scope = request.query["scope"] ?: ""
    if (request.query["probe"] != null) {
      return@get mapOf("closures" to (closures[scope] ?: 0))
    }
    Response.WS(
      Response.WS.Actions(
        open = { socket -> socket.send("open-$scope") },
        message = { socket, message ->
          when (message) {
            is Response.WS.Message.Text -> {
              if (message.value == "close") {
                socket.close(1000, "done")
              } else {
                socket.send("$scope:${message.value}")
              }
            }
            is Response.WS.Message.Binary -> socket.send(message.value)
          }
        },
        close = { _, _, _ -> closures[scope] = (closures[scope] ?: 0) + 1 },
      ),
    )
  }
}
