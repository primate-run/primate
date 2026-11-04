//go:build js && wasm

package main

import (
	"primate.run/go/core"
	"primate.run/go/route"
	"primate.run/go/session"
)

var _ = route.Get(func(_ route.Request) any {
	session.Create(core.Dict{"foo": "bar"})

	return session.Get()
})
