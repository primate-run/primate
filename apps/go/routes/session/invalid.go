//go:build js && wasm

package main

import (
	"primate.run/go/core"
	"primate.run/go/route"
	"primate.run/go/session"
)

var _ = route.Get(func(request route.Request) any {
	if err := session.From(request).Create(core.Dict{"foo": 42}); err != nil {
		panic(err)
	}
	return "unexpected session"
})
