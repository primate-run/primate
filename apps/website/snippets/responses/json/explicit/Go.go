package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Get(func(request route.Request) any {
	return response.JSON(map[string]any{"ok": true}, map[string]any{"status": 201})
})
