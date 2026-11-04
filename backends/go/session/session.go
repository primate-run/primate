//go:build js && wasm

package session

import (
	"encoding/json"
	"fmt"
	"syscall/js"

	"primate.run/go/core"
)

type SessionData = core.Dict

type SessionType struct {
	Id      func() string
	Exists  func() bool
	Create  func(SessionData) error
	Get     func() (SessionData, error)
	Try     func() (SessionData, error)
	Set     func(SessionData) error
	Destroy func() error
}

func await(promise js.Value) (js.Value, error) {
	type result struct {
		value js.Value
		err   error
	}
	completed := make(chan result, 1)
	resolve := js.FuncOf(func(_ js.Value, args []js.Value) any {
		completed <- result{value: args[0]}
		return nil
	})
	reject := js.FuncOf(func(_ js.Value, args []js.Value) any {
		completed <- result{err: fmt.Errorf("session operation failed: %s", args[0].String())}
		return nil
	})
	defer resolve.Release()
	defer reject.Release()
	promise.Call("then", resolve, reject)
	value := <-completed
	return value.value, value.err
}

func From(request core.Request) SessionType {
	s := request.Session
	read := func(method string) (SessionData, error) {
		value, err := await(s.Call(method))
		if err != nil {
			return nil, err
		}
		if value.IsNull() || value.IsUndefined() {
			return nil, nil
		}
		data := make(core.Dict)
		if err := json.Unmarshal([]byte(value.String()), &data); err != nil {
			return nil, err
		}
		return data, nil
	}
	write := func(method string, data SessionData) error {
		serialized, err := json.Marshal(data)
		if err != nil {
			return err
		}
		_, err = await(s.Call(method, string(serialized)))
		return err
	}

	return SessionType{
		Id: func() string {
			value := s.Get("id")
			if value.IsUndefined() || value.IsNull() {
				return ""
			}
			return value.String()
		},
		Exists: func() bool { return s.Get("exists").Bool() },
		Create: func(data SessionData) error { return write("create", data) },
		Get:    func() (SessionData, error) { return read("get") },
		Try:    func() (SessionData, error) { return read("try") },
		Set:    func(data SessionData) error { return write("set", data) },
		Destroy: func() error {
			_, err := await(s.Call("destroy"))
			return err
		},
	}
}
