package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Get(func(request route.Request) any {
	return response.Abort(map[string]any{"body": "Not Found", "status": 404})
})
