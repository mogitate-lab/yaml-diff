# YAML Parser Diff

Live: https://yaml-parser-diff.pages.dev

**Kubernetes and Ansible read the same YAML differently.**

A client-side developer tool that compares how four real, unmodified YAML parsers interpret the exact same YAML document—running directly in your browser via WebAssembly and JavaScript:

1. **`sigs.k8s.io/yaml v1.6.0`** (Kubernetes / `go.yaml.in/yaml/v2 v2.4.4`, Go WASM)
2. **`PyYAML 6.0.2`** (Ansible / `SafeLoader`, Pyodide v0.27.4)
3. **`go.yaml.in/yaml/v4 v4.0.0`** (Docker Compose / `compose-go v2.18.0`, Go WASM)
4. **`yaml (eemeli) v2.9.1`** (JavaScript / YAML 1.2 Core, Pure JS)

## Build & Test

```bash
npm install
npm run build:wasm   # Rebuilds public/parsers.wasm from go/
npm run test:58      # 58-case Native Go vs Go WASM regression test
npm run build        # Static output to dist/ (Cloudflare Pages ready)
npm run test:e2e     # Headless Chrome E2E verification
```
