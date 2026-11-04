//go:build js && wasm

package main

import (
	"primate.run/go/i18n"
	"primate.run/go/route"
)

var _ = route.Get(func(request route.Request) any {
	return i18n.T("foo.bar", i18n.Vars{"s": 4})
})
