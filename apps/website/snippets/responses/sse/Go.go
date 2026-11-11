package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Get(func(request route.Request) any {
	return response.SSE(func(source response.SSESource) func() {
		source.SendEvent("open", "hi!")
		return nil // Return a cleanup function when subscribing to external events.
	})
})
