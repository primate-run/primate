//go:build js && wasm

package core

import "primate.run/go/types"

type Object[T any] = types.Object[T]
type Array[T any] = types.Array[T]
type Dict = types.Dict
