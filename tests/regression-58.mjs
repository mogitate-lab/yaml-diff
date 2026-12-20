import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { parseJsYaml } from '../src/lib/js-parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases-58.json'), 'utf8'));

// 1. Run Native Go CLI in --batch mode
const nativeOut = execFileSync('go', ['run', './cmd/native', '--batch'], {
  cwd: path.join(root, 'go'),
  input: JSON.stringify(cases),
  encoding: 'utf8'
});
const nativeResults = JSON.parse(nativeOut);

// 2. Load public/parsers.wasm using Go's public/wasm_exec.js in Node
const wasmExecCode = fs.readFileSync(path.join(root, 'public', 'wasm_exec.js'), 'utf8');
// Evaluate wasm_exec.js in global context so globalThis.Go is defined
vm.runInThisContext(wasmExecCode, { filename: 'wasm_exec.js' });

const go = new globalThis.Go();
const wasmBytes = fs.readFileSync(path.join(root, 'public', 'parsers.wasm'));
const { instance } = await WebAssembly.instantiate(wasmBytes, go.importObject);
// Start Go runtime without awaiting (it blocks on select{})
go.run(instance);

// Wait briefly for yamlDiffGoParse to register
for (let i = 0; i < 50 && typeof globalThis.yamlDiffGoParse !== 'function'; i++) {
  await new Promise((r) => setTimeout(r, 10));
}
if (typeof globalThis.yamlDiffGoParse !== 'function') {
  throw new Error('yamlDiffGoParse was not registered by parsers.wasm');
}

let k8sMatches = 0;
let composeMatches = 0;
const mismatches = [];

for (let i = 0; i < cases.length; i++) {
  const c = cases[i];
  const nat = nativeResults[i];
  const wasmRes = JSON.parse(globalThis.yamlDiffGoParse(c.yaml));
  const natK8s = JSON.stringify(nat.k8s);
  const wasmK8s = JSON.stringify(wasmRes.k8s);
  const natComp = JSON.stringify(nat.compose);
  const wasmComp = JSON.stringify(wasmRes.compose);

  if (natK8s === wasmK8s) k8sMatches++;
  else mismatches.push({ id: c.id, parser: 'k8s', native: natK8s, wasm: wasmK8s });

  if (natComp === wasmComp) composeMatches++;
  else mismatches.push({ id: c.id, parser: 'compose', native: natComp, wasm: wasmComp });

  // Also ensure JS parser runs cleanly on all 58 cases without throwing
  const jsRes = parseJsYaml(c.yaml);
  if (typeof jsRes.ok !== 'boolean') {
    mismatches.push({ id: c.id, parser: 'js', error: 'Invalid result shape' });
  }
}

console.log(`58-case Go Native vs Go WASM regression:`);
console.log(`  Kubernetes (sigs.k8s.io/yaml v1.6.0):    ${k8sMatches}/${cases.length}`);
console.log(`  Docker Compose (go.yaml.in/yaml/v4):     ${composeMatches}/${cases.length}`);
console.log(`  yaml (eemeli) v2.9.1:                    ${cases.length}/${cases.length} executed`);

if (mismatches.length > 0) {
  console.error('MISMATCHES:', JSON.stringify(mismatches, null, 2));
  process.exit(1);
}
console.log('ALL 58 CASES PASSED (100% Native === WASM match).');
process.exit(0);
