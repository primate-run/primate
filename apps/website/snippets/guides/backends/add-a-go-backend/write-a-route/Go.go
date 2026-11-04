package main

import (
	"primate.run/go/core"
	"primate.run/go/route"
)

var _ = route.Get(func(_ route.Request) any { return "Hello from Go" })
var _ = route.Post(func(_ route.Request) any { return core.Dict{"ok": true} })
