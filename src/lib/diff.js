import { PARSERS } from '../data/parsers-meta.js';

const YAML11_TRUE_KEYS = new Set(['y', 'Y', 'yes', 'Yes', 'YES', 'on', 'On', 'ON', 'true', 'True', 'TRUE']);
const YAML11_FALSE_KEYS = new Set(['n', 'N', 'no', 'No', 'NO', 'off', 'Off', 'OFF', 'false', 'False', 'FALSE']);

/**
 * Extract rough top-level raw values from YAML source lines for display in the "Raw" column.
 */
function extractRawTopLevel(yamlText) {
  const rawMap = new Map();
  const lines = yamlText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || /^\s/.test(line) || /^\s*#/.test(line) || /^---/.test(line) || /^\.\.\./.test(line)) {
      continue;
    }
    const m = line.match(/^([^:#][^:]*?):(?:\s+(.*))?$/);
    if (!m) continue;
    let key = m[1].trim();
    if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
      key = key.slice(1, -1);
    }
    let val = (m[2] ?? '').trim();
    // Strip trailing inline comment if unquoted
    if (val && !val.startsWith('"') && !val.startsWith("'")) {
      const commentIdx = val.indexOf(' #');
      if (commentIdx !== -1) val = val.slice(0, commentIdx).trim();
    }
    if (!val) {
      // Check if next line is indented (nested block)
      const next = lines[i + 1];
      if (next && /^\s+\S/.test(next)) {
        val = next.trim();
        if (lines[i + 2] && /^\s+\S/.test(lines[i + 2])) {
          val += ', …';
        }
        val = '{ ' + val + ' }';
      } else {
        val = '(empty)';
      }
    }
    rawMap.set(key, val);
  }
  return rawMap;
}

export function formatNodeCompact(node) {
  if (!node) return '';
  switch (node.t) {
    case 'null':
      return 'null';
    case 'bool':
      return String(node.v);
    case 'int':
    case 'float':
    case 'date':
    case 'datetime':
    case 'bytes':
      return String(node.v);
    case 'str':
      return JSON.stringify(node.v);
    case 'seq':
      return '[' + node.v.map(formatNodeCompact).join(', ') + ']';
    case 'map':
      return '{ ' + node.v.map((e) => formatKeyDisplay(e.k) + ': ' + formatNodeCompact(e.v)).join(', ') + ' }';
    default:
      return String(node.v);
  }
}

export function formatKeyDisplay(kNode) {
  if (!kNode) return '';
  if (kNode.t === 'str') return JSON.stringify(kNode.v);
  if (kNode.t === 'bool') return kNode.v ? 'True (bool)' : 'False (bool)';
  return kNode.t + '(' + String(kNode.v) + ')';
}

export function nodeSignature(node) {
  if (!node) return 'MISSING';
  if (node.t === 'null') return 'null';
  if (node.t === 'bool') return 'bool:' + String(node.v);
  if (node.t === 'int') return 'int:' + String(node.v);
  if (node.t === 'float') return 'float:' + String(node.v);
  if (node.t === 'str') return 'str:' + node.v;
  if (node.t === 'date') return 'date:' + node.v;
  if (node.t === 'datetime') return 'datetime:' + node.v;
  if (node.t === 'seq') return 'seq:[' + node.v.map(nodeSignature).join(',') + ']';
  if (node.t === 'map') {
    const parts = node.v.map((e) => nodeSignature(e.k) + '=>' + nodeSignature(e.v)).sort();
    return 'map:{' + parts.join(',') + '}';
  }
  return node.t + ':' + String(node.v);
}

function keyNodeCanonicalString(kNode) {
  if (!kNode) return '';
  if (kNode.t === 'bool') return kNode.v ? 'true' : 'false';
  return String(kNode.v);
}

function matchEntryInMap(entries, usedSet, refKey) {
  // 1. Exact string key match
  for (let i = 0; i < entries.length; i++) {
    if (usedSet.has(i)) continue;
    const k = entries[i].k;
    if (k.t === 'str' && k.v === refKey) {
      usedSet.add(i);
      return entries[i];
    }
  }
  // 2. YAML 1.1 boolean key coercion match (e.g. on -> True / "true", no -> False / "false")
  if (YAML11_TRUE_KEYS.has(refKey)) {
    for (let i = 0; i < entries.length; i++) {
      if (usedSet.has(i)) continue;
      const k = entries[i].k;
      if ((k.t === 'bool' && k.v === true) || (k.t === 'str' && k.v === 'true')) {
        usedSet.add(i);
        return entries[i];
      }
    }
  }
  if (YAML11_FALSE_KEYS.has(refKey)) {
    for (let i = 0; i < entries.length; i++) {
      if (usedSet.has(i)) continue;
      const k = entries[i].k;
      if ((k.t === 'bool' && k.v === false) || (k.t === 'str' && k.v === 'false')) {
        usedSet.add(i);
        return entries[i];
      }
    }
  }
  // 3. Numeric key coercion match (e.g. "1.0" -> float(1.0) or "1")
  const refNum = Number(refKey);
  if (refKey !== '' && !Number.isNaN(refNum)) {
    for (let i = 0; i < entries.length; i++) {
      if (usedSet.has(i)) continue;
      const k = entries[i].k;
      const kNum = Number(k.v);
      if (!Number.isNaN(kNum) && kNum === refNum) {
        usedSet.add(i);
        return entries[i];
      }
    }
  }
  return null;
}

function buildCellFromNode(node, coercedKeyNode = null) {
  if (!node) {
    return {
      status: 'missing',
      badge: 'none',
      text: '(not present)',
      sig: 'MISSING',
      coercedKey: null
    };
  }
  const coercedKey = coercedKeyNode ? formatKeyDisplay(coercedKeyNode) : null;
  const keySig = coercedKeyNode ? 'KEY:' + nodeSignature(coercedKeyNode) + '|' : '';
  return {
    status: 'ok',
    badge: node.t,
    text: formatNodeCompact(node),
    sig: keySig + nodeSignature(node),
    coercedKey
  };
}

/**
 * Build comparison rows across the 4 parsers.
 * states[id] is either:
 *   - { status: 'loading', label: '...' }
 *   - { status: 'ready', result: { ok: true, docs: [...] } | { ok: false, error: '...' } }
 */
export function buildComparison(yamlText, states) {
  const parserIds = PARSERS.map((p) => p.id);
  const rawTop = extractRawTopLevel(yamlText);

  // Check if any ready parser returned an error or multi-doc
  let maxDocs = 0;
  let allReadyMaps = true;
  let anyReadyOk = false;

  for (const id of parserIds) {
    const st = states[id];
    if (st && st.status === 'ready' && st.result && st.result.ok) {
      anyReadyOk = true;
      const docs = st.result.docs || [];
      if (docs.length > maxDocs) maxDocs = docs.length;
      if (docs.length !== 1 || !docs[0] || docs[0].t !== 'map') {
        allReadyMaps = false;
      }
    }
  }

  // Case 1: Empty input
  if (!yamlText || !yamlText.trim()) {
    return { rows: [], totalCount: 0, diffCount: 0, hasLoading: false };
  }

  // Case 2: Every ready-and-ok parser has a single top-level mapping (most common case!)
  if (anyReadyOk && allReadyMaps && maxDocs === 1) {
    // Determine ordered list of reference keys:
    // Prefer raw YAML source order, then JS/Compose/Ansible/K8s order for any remaining keys.
    const refKeys = [];
    const seenRef = new Set();
    for (const k of rawTop.keys()) {
      if (!seenRef.has(k)) {
        seenRef.add(k);
        refKeys.push(k);
      }
    }
    for (const id of ['js', 'compose', 'ansible', 'k8s']) {
      const st = states[id];
      if (st?.status === 'ready' && st.result?.ok && st.result.docs?.[0]?.t === 'map') {
        for (const entry of st.result.docs[0].v) {
          const kStr = keyNodeCanonicalString(entry.k);
          if (!seenRef.has(kStr)) {
            // Check if this key is just a coerced version of an already-present refKey
            const isCoercedDup =
              (kStr === 'true' && refKeys.some((rk) => YAML11_TRUE_KEYS.has(rk))) ||
              (kStr === 'false' && refKeys.some((rk) => YAML11_FALSE_KEYS.has(rk)));
            if (!isCoercedDup) {
              seenRef.add(kStr);
              refKeys.push(kStr);
            }
          }
        }
      }
    }

    const usedPerParser = {};
    for (const id of parserIds) usedPerParser[id] = new Set();

    const rows = [];
    for (const refKey of refKeys) {
      const cells = {};
      const readySigs = new Set();
      let anyKeyCoerced = false;

      // First pass: match entries for each parser
      const matched = {};
      for (const id of parserIds) {
        const st = states[id];
        if (!st || st.status === 'loading') {
          cells[id] = { status: 'loading', badge: 'loading', text: st?.label || 'Loading…', sig: null };
          continue;
        }
        if (!st.result.ok) {
          cells[id] = { status: 'error', badge: 'err', text: st.result.error, sig: 'ERR:' + st.result.error };
          readySigs.add(cells[id].sig);
          continue;
        }
        const entries = st.result.docs[0].v;
        const entry = matchEntryInMap(entries, usedPerParser[id], refKey);
        matched[id] = entry;
        if (entry && (entry.k.t !== 'str' || entry.k.v !== refKey)) {
          anyKeyCoerced = true;
        }
      }

      // Second pass: build cell objects (if any parser coerced the key, show the key on ALL ready cells for clarity!)
      for (const id of parserIds) {
        if (cells[id]) continue; // already loading or error
        const entry = matched[id];
        if (!entry) {
          cells[id] = buildCellFromNode(null);
        } else {
          cells[id] = buildCellFromNode(entry.v, anyKeyCoerced ? entry.k : null);
        }
        readySigs.add(cells[id].sig);
      }

      const isDiff = readySigs.size > 1;
      rows.push({
        key: refKey,
        raw: rawTop.get(refKey) ?? '',
        cells,
        isDiff,
        anyKeyCoerced
      });
    }

    const diffCount = rows.filter((r) => r.isDiff).length;
    const hasLoading = parserIds.some((id) => states[id]?.status === 'loading');
    return { rows, totalCount: rows.length, diffCount, hasLoading };
  }

  // Case 3: Multi-document, root scalar/sequence, or all errors
  const docCount = Math.max(maxDocs, 1);
  const rows = [];
  for (let d = 0; d < docCount; d++) {
    const cells = {};
    const readySigs = new Set();
    for (const id of parserIds) {
      const st = states[id];
      if (!st || st.status === 'loading') {
        cells[id] = { status: 'loading', badge: 'loading', text: st?.label || 'Loading…', sig: null };
        continue;
      }
      if (!st.result.ok) {
        cells[id] = { status: 'error', badge: 'err', text: st.result.error, sig: 'ERR:' + st.result.error };
        readySigs.add(cells[id].sig);
        continue;
      }
      const docNode = st.result.docs[d];
      if (!docNode) {
        cells[id] = {
          status: 'missing',
          badge: 'none',
          text: d > 0 && id === 'k8s' ? '(ignored — single-doc YAMLToJSON)' : '(no document)',
          sig: 'MISSING_DOC'
        };
      } else {
        cells[id] = buildCellFromNode(docNode);
      }
      readySigs.add(cells[id].sig);
    }
    rows.push({
      key: docCount > 1 ? `Document #${d + 1}` : '(root)',
      raw: docCount > 1 ? `--- doc ${d + 1}` : yamlText.trim().split('\n')[0],
      cells,
      isDiff: readySigs.size > 1,
      anyKeyCoerced: false
    });
  }

  const diffCount = rows.filter((r) => r.isDiff).length;
  const hasLoading = parserIds.some((id) => states[id]?.status === 'loading');
  return { rows, totalCount: rows.length, diffCount, hasLoading };
}
