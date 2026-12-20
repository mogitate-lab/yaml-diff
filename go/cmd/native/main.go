package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"yaml-diff/core"
)

type BatchItem struct {
	ID   string `json:"id"`
	YAML string `json:"yaml"`
}

type BatchOutput struct {
	ID      string           `json:"id"`
	K8s     core.ParseResult `json:"k8s"`
	Compose core.ParseResult `json:"compose"`
}

func main() {
	data, err := io.ReadAll(os.Stdin)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if len(os.Args) > 1 && os.Args[1] == "--batch" {
		var items []BatchItem
		if err := json.Unmarshal(data, &items); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		out := make([]BatchOutput, len(items))
		for i, it := range items {
			out[i] = BatchOutput{
				ID:      it.ID,
				K8s:     core.ParseK8s(it.YAML),
				Compose: core.ParseCompose(it.YAML),
			}
		}
		enc := json.NewEncoder(os.Stdout)
		enc.Encode(out)
		return
	}
	fmt.Println(core.ParseBothJSON(string(data)))
}
