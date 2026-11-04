//go:build js && wasm

package main

import "primate.run/go/route"
import "primate.run/go/pema"
import "primate.run/go/types"

var schema = pema.Schema(types.Dict{
	"baz": pema.Int(),
	"foo": pema.String(),
})

var _ = route.Get(func(r route.Request) any {
	parsed, err := r.Query.Parse(schema, true)
	if err != nil {
		return err.Error()
	}
	return parsed
})
