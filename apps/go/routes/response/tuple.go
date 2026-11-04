//go:build js && wasm

package main

import (
	"primate.run/go/core"
	"primate.run/go/route"
)

// same like array
var _ = route.Get(func(_ route.Request) any {
	return core.Array[core.Dict]{{"foo": "bar"}, {"foo": 1}}
})
