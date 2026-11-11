package main

import (
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Get(func(request route.Request) any {
	return response.Binary([]byte{0, 127, 128, 255})
})
