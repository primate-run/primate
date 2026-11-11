//go:build js && wasm

package response

import (
	"encoding/json"
	"syscall/js"

	"primate.run/go/types"
)

type Dict = types.Dict

type SSESource struct {
	value js.Value
}

func (source SSESource) Close() {
	source.value.Call("close")
}

func (source SSESource) Send(data any) {
	source.value.Call("send", data)
}

func (source SSESource) SendEvent(name string, data any) {
	source.value.Call("send", name, data)
}

type WebSocket struct {
	value js.Value
}

func (socket WebSocket) Close(code int, reason ...string) {
	if len(reason) == 0 {
		socket.value.Call("close", code)
		return
	}
	socket.value.Call("close", code, reason[0])
}

func (socket WebSocket) Send(data any) {
	if bytes, ok := data.([]byte); ok {
		array := js.Global().Get("Uint8Array").New(len(bytes))
		js.CopyBytesToJS(array, bytes)
		socket.value.Call("send", array)
		return
	}
	socket.value.Call("send", data)
}

type WebSocketActions struct {
	Open    func(WebSocket)
	Message func(WebSocket, any)
	Close   func(WebSocket, int, string)
}

func tryMap(array []Dict, position uint8, fallback Dict) Dict {
	if len(array) <= int(position) {
		return fallback
	}
	return array[position]
}

func tryInt(array []int, position uint8, fallback int) int {
	if len(array) <= int(position) {
		return fallback
	}
	return array[position]
}

func serialize(data Dict) string {
	if data == nil {
		return ""
	}
	serialized, err := json.Marshal(data)
	if err != nil {
		return ""
	}
	return string(serialized)
}

func View(component string, props Dict, options ...Dict) any {
	var serde_props = serialize(props)
	var serde_options = serialize(tryMap(options, 0, Dict{}))

	return js.FuncOf(func(this js.Value, args []js.Value) any {
		return map[string]any{
			"handler":   "view",
			"component": component,
			"props":     serde_props,
			"options":   serde_options,
		}
	})
}

func Page(props Dict, options ...Dict) any {
	return tagged("page", map[string]any{
		"props":   serialize(props),
		"options": serialize(tryMap(options, 0, Dict{})),
	})
}

func Redirect(location string, ints ...int) any {
	var status = tryInt(ints, 0, 302)

	return js.FuncOf(func(this js.Value, args []js.Value) any {
		return map[string]any{
			"handler":  "redirect",
			"location": location,
			"status":   status,
		}
	})
}

func Error(options ...Dict) any {
	var serde_options = serialize(tryMap(options, 0, Dict{}))

	return js.FuncOf(func(this js.Value, args []js.Value) any {
		return map[string]any{
			"handler": "error",
			"options": serde_options,
		}
	})
}

func tagged(handler string, values map[string]any) any {
	values["handler"] = handler
	var callback js.Func
	callback = js.FuncOf(func(this js.Value, args []js.Value) any {
		defer callback.Release()
		return values
	})
	return callback
}

func Abort(options Dict) any {
	return tagged("abort", map[string]any{"options": serialize(options)})
}

func Binary(body []byte, options ...Dict) any {
	array := js.Global().Get("Uint8Array").New(len(body))
	js.CopyBytesToJS(array, body)
	return tagged("binary", map[string]any{
		"body": array, "options": serialize(tryMap(options, 0, Dict{})),
	})
}

func JSON(body any, options ...Dict) any {
	serialized, err := json.Marshal(body)
	if err != nil {
		panic(err)
	}
	return tagged("json", map[string]any{
		"body":    string(serialized),
		"options": serialize(tryMap(options, 0, Dict{})),
	})
}

func Null() any {
	return tagged("null", map[string]any{})
}

func Text(body string, options ...Dict) any {
	return tagged("text", map[string]any{
		"body": body, "options": serialize(tryMap(options, 0, Dict{})),
	})
}

func SSE(body func(SSESource) func(), options ...Dict) any {
	var setup js.Func
	setup = js.FuncOf(func(this js.Value, args []js.Value) any {
		defer setup.Release()
		cleanup := body(SSESource{value: args[0]})
		if cleanup == nil {
			return nil
		}
		var callback js.Func
		callback = js.FuncOf(func(this js.Value, args []js.Value) any {
			defer callback.Release()
			cleanup()
			return nil
		})
		return callback
	})
	return tagged("sse", map[string]any{
		"body": setup, "options": serialize(tryMap(options, 0, Dict{})),
	})
}

func WS(actions WebSocketActions) any {
	callbacks := map[string]any{}
	functions := []js.Func{}
	released := false
	var dispose js.Func
	release := func() {
		if released {
			return
		}
		released = true
		for _, callback := range functions {
			callback.Release()
		}
		dispose.Release()
	}
	if actions.Open != nil {
		callback := js.FuncOf(func(this js.Value, args []js.Value) any {
			actions.Open(WebSocket{value: args[0]})
			return nil
		})
		callbacks["open"] = callback
		functions = append(functions, callback)
	}
	if actions.Message != nil {
		callback := js.FuncOf(func(this js.Value, args []js.Value) any {
			var message any = args[1]
			if args[1].Type() == js.TypeString {
				message = args[1].String()
			} else {
				bytes := make([]byte, args[1].Get("byteLength").Int())
				js.CopyBytesToGo(bytes, args[1])
				message = bytes
			}
			actions.Message(WebSocket{value: args[0]}, message)
			return nil
		})
		callbacks["message"] = callback
		functions = append(functions, callback)
	}
	closeCallback := js.FuncOf(func(this js.Value, args []js.Value) any {
		defer release()
		if actions.Close != nil {
			actions.Close(WebSocket{value: args[0]}, args[1].Int(), args[2].String())
		}
		return nil
	})
	callbacks["close"] = closeCallback
	functions = append(functions, closeCallback)
	dispose = js.FuncOf(func(this js.Value, args []js.Value) any {
		release()
		return nil
	})
	return tagged("ws", map[string]any{
		"actions": callbacks, "dispose": dispose,
	})
}
