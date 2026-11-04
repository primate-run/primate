//go:build js && wasm

package main

import (
	"primate.run/go/core"
	"primate.run/go/route"
)

var _ = route.Get(func(_ route.Request) any {
	return core.Dict{"foo": "bar", "bar": 1}
})
