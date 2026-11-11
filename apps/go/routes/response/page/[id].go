//go:build js && wasm

package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
	"primate.run/go/types"
)

var _ = route.Get(func(request route.Request) any {
	id, _ := request.Path.Get("id")
	options := types.Dict{}
	if request.Query.Has("created") {
		options["status"] = 201
	}
	return response.Page(types.Dict{"id": id, "variant": "dynamic"}, options)
})
