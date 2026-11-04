package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Post(func(request route.Request) any {
	return response.Text("Hello from Go!", map[string]any{"status": 201})
})
