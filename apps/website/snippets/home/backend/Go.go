package main

import (
	"primate.run/go/core"
	"primate.run/go/response"
	"primate.run/go/route"
)

var _ = route.Get(func(_ route.Request) any {
	posts := core.Array[core.Dict]{core.Dict{
		"id":    1,
		"title": "First post",
	}}

	return response.View("Index.jsx", core.Dict{
		"posts": posts,
	})
})
