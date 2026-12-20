//go:build js && wasm

package main

import (
	"syscall/js"
	"yaml-diff/core"
)

func parseBoth(_ js.Value, args []js.Value) any {
	if len(args) < 1 {
		return `{"error":"missing input"}`
	}
	return core.ParseBothJSON(args[0].String())
}

func main() {
	js.Global().Set("yamlDiffGoParse", js.FuncOf(parseBoth))
	select {}
}
