package routes.ws

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get {
    Response.WS(
      Response.WS.Actions(
        open = { socket -> socket.send("hello") },
        message = { socket, message ->
          when (message) {
            is Response.WS.Message.Text -> socket.send(message.value)
            is Response.WS.Message.Binary -> socket.send(message.value)
          }
        },
      ),
    )
  }
}
