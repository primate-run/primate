package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Get(func(request route.Request) any {
	return response.Page(map[string]any{"name": "Ada"})
})
