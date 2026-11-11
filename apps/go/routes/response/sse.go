//go:build js && wasm

package main

import (
	"sync"

	"primate.run/go/response"
	"primate.run/go/route"
)

var sseMu sync.Mutex
var sseCleanups = map[string]int{}
var sseSources = map[string]response.SSESource{}

var _ = route.Get(func(request route.Request) any {
	scope, _ := request.Query.Get("scope")
	if request.Query.Has("emit") {
		sseMu.Lock()
		source, found := sseSources[scope]
		sseMu.Unlock()
		if found {
			source.SendEvent("late", scope)
		}
		return map[string]any{"sent": found}
	}
	if request.Query.Has("probe") {
		sseMu.Lock()
		defer sseMu.Unlock()
		return map[string]any{"cleanups": sseCleanups[scope]}
	}
	hold := request.Query.Has("hold")
	return response.SSE(func(source response.SSESource) func() {
		source.SendEvent("scope", scope)
		if hold {
			sseMu.Lock()
			sseSources[scope] = source
			sseMu.Unlock()
		}
		if !hold {
			source.Close()
		}
		return func() {
			sseMu.Lock()
			delete(sseSources, scope)
			sseCleanups[scope]++
			sseMu.Unlock()
		}
	})
})
