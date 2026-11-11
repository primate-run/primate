package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Get(func(request route.Request) any {
	return response.WS(response.WebSocketActions{
		Open: func(socket response.WebSocket) { socket.Send("hello") },
		Message: func(socket response.WebSocket, message any) {
			socket.Send(message)
		},
	})
})
