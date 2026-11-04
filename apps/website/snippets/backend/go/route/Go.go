package main

import (
	"primate.run/go/route"
)

var _ = route.Get(func(_ route.Request) any { return "Hello from Go" })
