//go:build js && wasm

package main

import (
	"sync"

	"primate.run/go/response"
	"primate.run/go/route"
)

var wsMu sync.Mutex
var wsClosures = map[string]int{}

var _ = route.Get(func(request route.Request) any {
	scope, _ := request.Query.Get("scope")
	if request.Query.Has("probe") {
		wsMu.Lock()
		defer wsMu.Unlock()
		return map[string]any{"closures": wsClosures[scope]}
	}
	return response.WS(response.WebSocketActions{
		Open: func(socket response.WebSocket) {
			socket.Send("open-" + scope)
		},
		Message: func(socket response.WebSocket, message any) {
			if text, ok := message.(string); ok {
				if text == "close" {
					socket.Close(1000, "done")
					return
				}
				socket.Send(scope + ":" + text)
				return
			}
			socket.Send(message)
		},
		Close: func(_ response.WebSocket, _ int, _ string) {
			wsMu.Lock()
			wsClosures[scope]++
			wsMu.Unlock()
		},
	})
})
