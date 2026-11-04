//go:build js && wasm

package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Get(func(_ route.Request) any {
	return response.View("index.svelte", route.Props{"hello": "world"})
})
