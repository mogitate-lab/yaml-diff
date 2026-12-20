export const PARSERS = [
  {
    id: 'k8s',
    primary: 'sigs.k8s.io/yaml v1.6.0',
    secondary: 'Kubernetes',
    runtimeNote: 'go.yaml.in/yaml/v2 v2.4.4 · Go WASM',
    tooltip: 'sigs.k8s.io/yaml.YAMLToJSON — default kubectl YAML→JSON path',
    sourceUrl: 'https://github.com/kubernetes-sigs/yaml',
    toolSourceUrl: 'https://github.com/kubernetes/kubernetes/blob/master/go.mod',
    toolSourceLabel: 'kubernetes/go.mod',
    engine: 'go-wasm'
  },
  {
    id: 'ansible',
    primary: 'PyYAML 6.0.2',
    secondary: 'Ansible',
    runtimeNote: 'SafeLoader · Pyodide v0.27.4',
    tooltip: 'PyYAML SafeLoader (duplicate keys: last one wins, as in Ansible\'s default, which also warns)',
    sourceUrl: 'https://github.com/yaml/pyyaml',
    toolSourceUrl: 'https://github.com/ansible/ansible/blob/devel/lib/ansible/_internal/_yaml/_loader.py',
    toolSourceLabel: 'ansible/_loader.py',
    engine: 'pyodide'
  },
  {
    id: 'compose',
    primary: 'go.yaml.in/yaml/v4 v4.0.0',
    secondary: 'Docker Compose',
    runtimeNote: 'compose-go v2.18.0 · Go WASM',
    tooltip: 'Raw YAML decode stage in compose-go (before ${VAR} interpolation)',
    sourceUrl: 'https://github.com/yaml/go-yaml',
    toolSourceUrl: 'https://github.com/compose-spec/compose-go/blob/main/go.mod',
    toolSourceLabel: 'compose-go/go.mod',
    engine: 'go-wasm'
  },
  {
    id: 'js',
    primary: 'yaml (eemeli) v2.9.1',
    secondary: 'JavaScript / YAML 1.2 Core',
    runtimeNote: 'Pure JS',
    tooltip: 'eemeli/yaml v2.9.1 default YAML 1.2 Core schema in JavaScript (IEEE-754 numbers)',
    sourceUrl: 'https://github.com/eemeli/yaml',
    toolSourceUrl: 'https://github.com/eemeli/yaml/releases/tag/v2.9.1',
    toolSourceLabel: 'eemeli/yaml v2.9.1',
    engine: 'js'
  }
];
