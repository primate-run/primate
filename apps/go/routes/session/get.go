//go:build js && wasm

package main

import (
	"primate.run/go/route"
	"primate.run/go/session"
)

var _ = route.Get(func(request route.Request) any {
	data, err := session.From(request).Try()
	if err != nil {
		panic(err)
	}
	if len(data) == 0 {
		return nil
	}
	return data
})
