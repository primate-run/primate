//go:build js && wasm

package main

import (
	"time"

	"primate.run/go/core"
	"primate.run/go/route"
	"primate.run/go/session"
)

var _ = route.Get(func(request route.Request) any {
	value := request.Query.Try("foo")
	if value == "" {
		value = "bar"
	}
	s := session.From(request)
	if err := s.Create(core.Dict{"foo": value}); err != nil {
		panic(err)
	}
	if !s.Exists() || s.Id() == "" {
		panic("session ID not updated after creation")
	}
	// Native timers resume the shared Go scheduler outside the request's JS scope.
	time.Sleep(10 * time.Millisecond)

	data, err := s.Get()
	if err != nil {
		panic(err)
	}
	return data
})
