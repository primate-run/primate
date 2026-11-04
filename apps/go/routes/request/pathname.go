//go:build js && wasm

package main

import "primate.run/go/route"

var _ = route.Get(func(request route.Request) any {
	return request.Url.Pathname
})
