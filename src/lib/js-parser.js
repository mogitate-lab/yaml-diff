import YAML from 'yaml';

function jsValToNode(v) {
  if (v === null || v === undefined) {
    return { t: 'null', v: null };
  }
  if (typeof v === 'boolean') {
    return { t: 'bool', v };
  }
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return { t: 'float', v: 'NaN' };
    if (v === Infinity) return { t: 'float', v: '+Inf' };
    if (v === -Infinity) return { t: 'float', v: '-Inf' };
    if (Object.is(v, -0)) return { t: 'float', v: '-0' };
    if (Number.isInteger(v)) return { t: 'int', v: String(v) };
    return { t: 'float', v: String(v) };
  }
  if (typeof v === 'bigint') {
    return { t: 'int', v: v.toString() };
  }
  if (typeof v === 'string') {
    return { t: 'str', v };
  }
  if (v instanceof Date) {
    return { t: 'datetime', v: v.toISOString() };
  }
  if (Array.isArray(v)) {
    return { t: 'seq', v: v.map(jsValToNode) };
  }
  if (v instanceof Map) {
    return {
      t: 'map',
      v: Array.from(v.entries()).map(([k, val]) => ({
        k: jsValToNode(k),
        v: jsValToNode(val)
      }))
    };
  }
  if (typeof v === 'object') {
    return {
      t: 'map',
      v: Object.keys(v).map((k) => ({
        k: { t: 'str', v: k },
        v: jsValToNode(v[k])
      }))
    };
  }
  return { t: 'str', v: String(v) };
}

export function parseJsYaml(input) {
  try {
    if (!input || !input.trim()) {
      return { ok: true, docs: [] };
    }
    const documents = YAML.parseAllDocuments(input);
    for (const doc of documents) {
      if (doc.errors && doc.errors.length > 0) {
        return { ok: false, error: doc.errors[0].message.split('\n')[0] };
      }
    }
    const docs = documents.map((doc) => jsValToNode(doc.toJS()));
    return { ok: true, docs };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message.split('\n')[0] : String(err) };
  }
}
