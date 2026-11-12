package main

import (
	"primate.run/go/route"
	"primate.run/go/session"
	"primate.run/go/types"
)

var _ = route.Get(func(request route.Request) any {
	s := session.From(request)
	if err := s.Create(types.Dict{"user_id": 42}); err != nil {
		panic(err)
	}
	data, err := s.Get()
	if err != nil {
		panic(err)
	}
	return data
})
