//go:build js && wasm

package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
	"primate.run/go/types"
)

var _ = route.Get(func(request route.Request) any {
	kind, _ := request.Query.Get("type")
	switch kind {
	case "abort":
		return response.Abort(types.Dict{"body": "teapot", "status": 418})
	case "binary":
		return response.Binary([]byte{0, 127, 128, 255})
	case "json":
		return response.JSON(types.Dict{"ok": true}, types.Dict{"status": 201})
	case "null":
		return response.Null()
	default:
		return response.Text("created", types.Dict{"status": 202})
	}
})
