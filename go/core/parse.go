package core

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	yamlv4 "go.yaml.in/yaml/v4"
	k8syaml "sigs.k8s.io/yaml"
)

type Node struct {
	Type  string `json:"t"`
	Value any    `json:"v"`
}

type MapEntry struct {
	Key Node `json:"k"`
	Val Node `json:"v"`
}

type ParseResult struct {
	OK    bool   `json:"ok"`
	Docs  []Node `json:"docs,omitempty"`
	Error string `json:"error,omitempty"`
}

type BothResults struct {
	K8s     ParseResult `json:"k8s"`
	Compose ParseResult `json:"compose"`
}

// ParseK8s runs sigs.k8s.io/yaml.YAMLToJSON (exact kubectl YAML->JSON path).
func ParseK8s(input string) ParseResult {
	jsonBytes, err := k8syaml.YAMLToJSON([]byte(input))
	if err != nil {
		return ParseResult{OK: false, Error: err.Error()}
	}
	trimmed := bytes.TrimSpace(jsonBytes)
	if len(trimmed) == 0 {
		return ParseResult{OK: true, Docs: []Node{}}
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.UseNumber()
	node, err := decodeJSONValue(dec)
	if err != nil {
		return ParseResult{OK: false, Error: err.Error()}
	}
	return ParseResult{OK: true, Docs: []Node{node}}
}

func decodeJSONValue(dec *json.Decoder) (Node, error) {
	tok, err := dec.Token()
	if err != nil {
		return Node{}, err
	}
	return tokenToNode(dec, tok)
}

func tokenToNode(dec *json.Decoder, tok json.Token) (Node, error) {
	switch v := tok.(type) {
	case nil:
		return Node{Type: "null", Value: nil}, nil
	case bool:
		return Node{Type: "bool", Value: v}, nil
	case json.Number:
		s := v.String()
		if strings.ContainsAny(s, ".eE") || s == "-0" {
			// Normalize float representation cleanly
			f, err := strconv.ParseFloat(s, 64)
			if err == nil {
				if f == 0 && math.Signbit(f) {
					return Node{Type: "float", Value: "-0"}, nil
				}
				return Node{Type: "float", Value: strconv.FormatFloat(f, 'g', -1, 64)}, nil
			}
			return Node{Type: "float", Value: s}, nil
		}
		return Node{Type: "int", Value: s}, nil
	case string:
		return Node{Type: "str", Value: v}, nil
	case json.Delim:
		if v == '[' {
			items := []Node{}
			for dec.More() {
				item, err := decodeJSONValue(dec)
				if err != nil {
					return Node{}, err
				}
				items = append(items, item)
			}
			if _, err := dec.Token(); err != nil {
				return Node{}, err
			}
			return Node{Type: "seq", Value: items}, nil
		}
		if v == '{' {
			entries := []MapEntry{}
			for dec.More() {
				kTok, err := dec.Token()
				if err != nil {
					return Node{}, err
				}
				kStr, ok := kTok.(string)
				if !ok {
					kStr = fmt.Sprint(kTok)
				}
				val, err := decodeJSONValue(dec)
				if err != nil {
					return Node{}, err
				}
				entries = append(entries, MapEntry{
					Key: Node{Type: "str", Value: kStr},
					Val: val,
				})
			}
			if _, err := dec.Token(); err != nil {
				return Node{}, err
			}
			return Node{Type: "map", Value: entries}, nil
		}
	}
	return Node{Type: "str", Value: fmt.Sprint(tok)}, nil
}

// ParseCompose runs go.yaml.in/yaml/v4 NewDecoder (compose-go raw YAML parse stage).
func ParseCompose(input string) ParseResult {
	dec := yamlv4.NewDecoder(strings.NewReader(input))
	docs := []Node{}
	for {
		var raw any
		err := dec.Decode(&raw)
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return ParseResult{OK: false, Error: err.Error()}
		}
		docs = append(docs, goValToNode(raw))
	}
	return ParseResult{OK: true, Docs: docs}
}

func goValToNode(v any) Node {
	if v == nil {
		return Node{Type: "null", Value: nil}
	}
	switch x := v.(type) {
	case bool:
		return Node{Type: "bool", Value: x}
	case int:
		return Node{Type: "int", Value: strconv.Itoa(x)}
	case int64:
		return Node{Type: "int", Value: strconv.FormatInt(x, 10)}
	case uint64:
		return Node{Type: "int", Value: strconv.FormatUint(x, 10)}
	case float64:
		if math.IsNaN(x) {
			return Node{Type: "float", Value: "NaN"}
		}
		if math.IsInf(x, 1) {
			return Node{Type: "float", Value: "+Inf"}
		}
		if math.IsInf(x, -1) {
			return Node{Type: "float", Value: "-Inf"}
		}
		if x == 0 && math.Signbit(x) {
			return Node{Type: "float", Value: "-0"}
		}
		return Node{Type: "float", Value: strconv.FormatFloat(x, 'g', -1, 64)}
	case string:
		return Node{Type: "str", Value: x}
	case time.Time:
		return Node{Type: "datetime", Value: x.UTC().Format(time.RFC3339Nano)}
	case []any:
		items := make([]Node, len(x))
		for i, item := range x {
			items[i] = goValToNode(item)
		}
		return Node{Type: "seq", Value: items}
	case map[string]any:
		keys := make([]string, 0, len(x))
		for k := range x {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		entries := make([]MapEntry, len(keys))
		for i, k := range keys {
			entries[i] = MapEntry{
				Key: Node{Type: "str", Value: k},
				Val: goValToNode(x[k]),
			}
		}
		return Node{Type: "map", Value: entries}
	case map[any]any:
		entries := make([]MapEntry, 0, len(x))
		for k, val := range x {
			entries = append(entries, MapEntry{
				Key: goValToNode(k),
				Val: goValToNode(val),
			})
		}
		sort.Slice(entries, func(i, j int) bool {
			return fmt.Sprint(entries[i].Key.Value) < fmt.Sprint(entries[j].Key.Value)
		})
		return Node{Type: "map", Value: entries}
	default:
		return Node{Type: "str", Value: fmt.Sprint(x)}
	}
}

func ParseBothJSON(input string) string {
	res := BothResults{
		K8s:     ParseK8s(input),
		Compose: ParseCompose(input),
	}
	b, _ := json.Marshal(res)
	return string(b)
}
