import './styles.css';
import { PARSERS } from './data/parsers-meta.js';
import { PRESETS } from './data/presets.js';
import killerPrecomputed from './data/killer-precomputed.json';
import { parseJsYaml } from './lib/js-parser.js';
import pyRunnerSource from './lib/py-runner.py?raw';
import { buildComparison } from './lib/diff.js';
import { encodeYamlHash, decodeYamlHash } from './lib/hash.js';

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/';
const PYODIDE_SCRIPT_URL = PYODIDE_INDEX_URL + 'pyodide.js';

const state = {
  yaml: killerPrecomputed.yaml,
  activePreset: 'killer',
  diffOnly: false,
  // Engine lifecycle: 'idle' | 'loading' | 'ready' | 'error'
  goStatus: 'idle',
  goError: null,
  pyStatus: 'idle',
  pyError: null,
  pyParseFn: null,
  // Current parse states for the 4 columns
  colStates: {
    k8s: { status: 'ready', result: killerPrecomputed.results.k8s, precomputed: true },
    ansible: { status: 'ready', result: killerPrecomputed.results.ansible, precomputed: true },
    compose: { status: 'ready', result: killerPrecomputed.results.compose, precomputed: true },
    js: { status: 'ready', result: killerPrecomputed.results.js, precomputed: false }
  }
};

let goLoadPromise = null;
let pyLoadPromise = null;
let parseDebounceTimer = null;

// DOM elements
const els = {
  editor: document.getElementById('yaml-editor'),
  presetBar: document.getElementById('preset-bar'),
  diffOnlyToggle: document.getElementById('diff-only-toggle'),
  shareBtn: document.getElementById('share-btn'),
  loadLiveBtn: document.getElementById('load-live-btn'),
  summaryBadge: document.getElementById('summary-badge'),
  engineStatus: document.getElementById('engine-status'),
  tableHead: document.getElementById('diff-thead'),
  tableBody: document.getElementById('diff-tbody')
};

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.addEventListener('load', () => {
      script.dataset.loaded = '1';
      resolve();
    }, { once: true });
    script.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
    document.head.appendChild(script);
  });
}

function ensureGoWasm() {
  if (state.goStatus === 'ready') return Promise.resolve();
  if (goLoadPromise) return goLoadPromise;

  state.goStatus = 'loading';
  state.goError = null;
  renderEngineStatus();

  goLoadPromise = (async () => {
    try {
      await loadScriptOnce('/wasm_exec.js');
      const go = new window.Go();
      const resp = await fetch('/parsers.wasm');
      if (!resp.ok) throw new Error('HTTP ' + resp.status + ' loading parsers.wasm');

      // The production host may store parsers.wasm gzip-compressed.
      // Detect the gzip magic bytes and inflate in the browser; a plain
      // (uncompressed) parsers.wasm from a local build still works unchanged.
      let bytes = new Uint8Array(await resp.arrayBuffer());
      if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
        const inflated = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = new Uint8Array(await new Response(inflated).arrayBuffer());
      }
      const res = await WebAssembly.instantiate(bytes, go.importObject);
      const instance = res.instance;

      // go.run never resolves because main() blocks on select{}
      go.run(instance).catch((err) => {
        console.error('Go WASM runtime exited:', err);
      });

      for (let i = 0; i < 100 && typeof window.yamlDiffGoParse !== 'function'; i++) {
        await new Promise((r) => setTimeout(r, 15));
      }
      if (typeof window.yamlDiffGoParse !== 'function') {
        throw new Error('yamlDiffGoParse not registered');
      }

      state.goStatus = 'ready';
      renderEngineStatus();
      runLiveParse();
    } catch (err) {
      state.goStatus = 'error';
      state.goError = err?.message || String(err);
      goLoadPromise = null;
      renderEngineStatus();
      runLiveParse();
    }
  })();

  return goLoadPromise;
}

function ensurePyodide() {
  if (state.pyStatus === 'ready') return Promise.resolve();
  if (pyLoadPromise) return pyLoadPromise;

  state.pyStatus = 'loading';
  state.pyError = null;
  renderEngineStatus();

  pyLoadPromise = (async () => {
    try {
      await loadScriptOnce(PYODIDE_SCRIPT_URL);
      const pyodide = await window.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
      await pyodide.loadPackage('pyyaml');
      pyodide.runPython(pyRunnerSource);
      state.pyParseFn = pyodide.globals.get('parse_pyyaml');
      state.pyStatus = 'ready';
      renderEngineStatus();
      runLiveParse();
    } catch (err) {
      state.pyStatus = 'error';
      state.pyError = err?.message || String(err);
      pyLoadPromise = null;
      renderEngineStatus();
      runLiveParse();
    }
  })();

  return pyLoadPromise;
}

function triggerLiveParsers() {
  ensureGoWasm();
  ensurePyodide();
}

/**
 * CRITICAL (Duet check #2):
 * The moment input differs from the precomputed killer sample, immediately clear
 * any precomputed values for parsers whose live engine is not ready yet, so old
 * sample values NEVER appear alongside new input.
 */
function runLiveParse() {
  const src = state.yaml;
  const isExactKiller = src === killerPrecomputed.yaml;

  // 1. Pure JS parser (eemeli/yaml v2.9.1) is always 0ms live
  state.colStates.js = {
    status: 'ready',
    result: parseJsYaml(src),
    precomputed: false
  };

  // 2. Go WASM (Kubernetes + Docker Compose)
  if (state.goStatus === 'ready') {
    try {
      const both = JSON.parse(window.yamlDiffGoParse(src));
      state.colStates.k8s = { status: 'ready', result: both.k8s, precomputed: false };
      state.colStates.compose = { status: 'ready', result: both.compose, precomputed: false };
    } catch (err) {
      const msg = err?.message || String(err);
      state.colStates.k8s = { status: 'ready', result: { ok: false, error: msg }, precomputed: false };
      state.colStates.compose = { status: 'ready', result: { ok: false, error: msg }, precomputed: false };
    }
  } else if (isExactKiller) {
    state.colStates.k8s = { status: 'ready', result: killerPrecomputed.results.k8s, precomputed: true };
    state.colStates.compose = { status: 'ready', result: killerPrecomputed.results.compose, precomputed: true };
  } else if (state.goStatus === 'error') {
    const errRes = { ok: false, error: `Go WASM failed to load: ${state.goError}` };
    state.colStates.k8s = { status: 'ready', result: errRes, precomputed: false };
    state.colStates.compose = { status: 'ready', result: errRes, precomputed: false };
  } else {
    state.colStates.k8s = { status: 'loading', label: 'Loading Go WASM…' };
    state.colStates.compose = { status: 'loading', label: 'Loading Go WASM…' };
  }

  // 3. Pyodide (PyYAML 6.0.2 / Ansible)
  if (state.pyStatus === 'ready' && state.pyParseFn) {
    try {
      const pyRes = JSON.parse(state.pyParseFn(src));
      state.colStates.ansible = { status: 'ready', result: pyRes, precomputed: false };
    } catch (err) {
      state.colStates.ansible = {
        status: 'ready',
        result: { ok: false, error: err?.message || String(err) },
        precomputed: false
      };
    }
  } else if (isExactKiller) {
    state.colStates.ansible = { status: 'ready', result: killerPrecomputed.results.ansible, precomputed: true };
  } else if (state.pyStatus === 'error') {
    state.colStates.ansible = {
      status: 'ready',
      result: { ok: false, error: `Pyodide failed to load: ${state.pyError}` },
      precomputed: false
    };
  } else {
    state.colStates.ansible = { status: 'loading', label: 'Loading PyYAML (Pyodide)…' };
  }

  renderTable();
  renderEngineStatus();
}

function renderTableHeader() {
  const colsHtml = PARSERS.map((p) => `
    <th scope="col" class="col-parser" title="${escapeHtml(p.tooltip)}">
      <div class="th-primary">${escapeHtml(p.primary)}</div>
      <div class="th-secondary">${escapeHtml(p.secondary)}</div>
      <div class="th-meta">
        <span>${escapeHtml(p.runtimeNote)}</span>
        <span class="th-links">
          <a href="${escapeHtml(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">parser</a>
          ·
          <a href="${escapeHtml(p.toolSourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.toolSourceLabel)}</a>
        </span>
      </div>
    </th>
  `).join('');

  els.tableHead.innerHTML = `
    <tr>
      <th scope="col" class="col-key">Key</th>
      <th scope="col" class="col-raw">Raw input</th>
      ${colsHtml}
    </tr>
  `;
}

function renderCellHtml(cell, isMinority) {
  if (cell.status === 'loading') {
    return `<td class="cell-loading"><span class="spinner" aria-hidden="true"></span><span>${escapeHtml(cell.text)}</span></td>`;
  }
  if (cell.status === 'error') {
    return `<td class="cell-error"><span class="badge badge-err">err</span> <code class="val-err">${escapeHtml(cell.text)}</code></td>`;
  }
  const coercedHtml = cell.coercedKey
    ? `<div class="key-coerced">key → <code>${escapeHtml(cell.coercedKey)}</code></div>`
    : '';
  const minorityClass = isMinority ? ' cell-minority' : '';
  return `
    <td class="cell-val${minorityClass}">
      ${coercedHtml}
      <span class="badge badge-${escapeHtml(cell.badge)}">${escapeHtml(cell.badge)}</span>
      <code class="val-code">${escapeHtml(cell.text)}</code>
    </td>
  `;
}

function renderTable() {
  const { rows, totalCount, diffCount, hasLoading } = buildComparison(state.yaml, state.colStates);

  if (totalCount === 0) {
    els.summaryBadge.textContent = 'Empty YAML';
    els.summaryBadge.className = 'summary-badge';
    els.tableBody.innerHTML = `<tr><td colspan="6" class="empty-row">Paste YAML below or choose a preset to compare parsers.</td></tr>`;
    return;
  }

  const loadingSuffix = hasLoading ? ' · loading live parsers…' : '';
  els.summaryBadge.textContent = `${diffCount} / ${totalCount} ${totalCount === 1 ? 'entry' : 'entries'} differ${loadingSuffix}`;
  els.summaryBadge.className = diffCount > 0 ? 'summary-badge has-diffs' : 'summary-badge all-match';

  const visibleRows = state.diffOnly ? rows.filter((r) => r.isDiff) : rows;
  if (visibleRows.length === 0) {
    els.tableBody.innerHTML = `<tr><td colspan="6" class="empty-row">All ${totalCount} entries match across loaded parsers.</td></tr>`;
    return;
  }

  els.tableBody.innerHTML = visibleRows.map((row) => {
    // Identify minority signatures when a row differs so outlier cells stand out clearly
    const sigCounts = new Map();
    if (row.isDiff) {
      for (const p of PARSERS) {
        const c = row.cells[p.id];
        if (c && c.sig) sigCounts.set(c.sig, (sigCounts.get(c.sig) || 0) + 1);
      }
    }
    const maxCount = Math.max(0, ...sigCounts.values());

    const parserCellsHtml = PARSERS.map((p) => {
      const c = row.cells[p.id];
      const isMinority = row.isDiff && c && c.sig && (sigCounts.get(c.sig) < maxCount || maxCount === 1);
      return renderCellHtml(c, isMinority);
    }).join('');

    return `
      <tr class="${row.isDiff ? 'row-diff' : 'row-match'}">
        <th scope="row" class="cell-key"><code>${escapeHtml(row.key)}</code></th>
        <td class="cell-raw"><code>${escapeHtml(row.raw)}</code></td>
        ${parserCellsHtml}
      </tr>
    `;
  }).join('');
}

function renderEngineStatus() {
  const pill = (label, status) => {
    const map = {
      idle: { cls: 'st-idle', text: 'Precomputed' },
      loading: { cls: 'st-loading', text: 'Loading…' },
      ready: { cls: 'st-ready', text: 'Live' },
      error: { cls: 'st-error', text: 'Load error' }
    };
    const info = map[status] || map.idle;
    return `<span class="engine-pill ${info.cls}"><strong>${escapeHtml(label)}</strong>: ${info.text}</span>`;
  };

  els.engineStatus.innerHTML = [
    pill('Go WASM (K8s + Compose)', state.goStatus),
    pill('Pyodide (PyYAML 6.0.2)', state.pyStatus),
    pill('yaml (eemeli) v2.9.1', 'ready')
  ].join('');

  const allStarted = state.goStatus !== 'idle' && state.pyStatus !== 'idle';
  els.loadLiveBtn.hidden = allStarted;
}

function renderPresets() {
  els.presetBar.innerHTML = PRESETS.map((p) => `
    <button
      type="button"
      class="preset-btn${state.activePreset === p.id ? ' is-active' : ''}"
      data-preset="${escapeHtml(p.id)}"
      title="${escapeHtml(p.description)}"
    >${escapeHtml(p.label)}</button>
  `).join('');
}

function handleYamlInput(newYaml, presetId = null) {
  state.yaml = newYaml;
  state.activePreset = presetId;
  renderPresets();

  // Trigger lazy loading on any edit or preset switch
  if (newYaml !== killerPrecomputed.yaml) {
    triggerLiveParsers();
  }

  // Immediately clear stale precomputed values if live parsers aren't ready yet!
  if (newYaml !== killerPrecomputed.yaml && (state.goStatus !== 'ready' || state.pyStatus !== 'ready')) {
    runLiveParse();
    return;
  }

  clearTimeout(parseDebounceTimer);
  parseDebounceTimer = setTimeout(() => {
    runLiveParse();
  }, 80);
}

function init() {
  renderTableHeader();

  // Check if URL has a #yaml=... hash
  const fromHash = decodeYamlHash(window.location.hash);
  if (fromHash !== null) {
    state.yaml = fromHash;
    state.activePreset = null;
    els.editor.value = fromHash;
    renderPresets();
    if (fromHash !== killerPrecomputed.yaml) {
      triggerLiveParsers();
      runLiveParse();
    } else {
      renderTable();
      renderEngineStatus();
    }
  } else {
    els.editor.value = state.yaml;
    renderPresets();
    renderTable();
    renderEngineStatus();
  }

  // Lazy-load trigger when user focuses the editor
  els.editor.addEventListener('focus', () => {
    triggerLiveParsers();
  });

  // Live edit handler
  els.editor.addEventListener('input', (e) => {
    handleYamlInput(e.target.value, null);
  });

  // Preset selector
  els.presetBar.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-preset]');
    if (!btn) return;
    const preset = PRESETS.find((p) => p.id === btn.dataset.preset);
    if (!preset) return;
    els.editor.value = preset.yaml;
    handleYamlInput(preset.yaml, preset.id);
  });

  // Diff-only filter
  els.diffOnlyToggle.addEventListener('change', (e) => {
    state.diffOnly = e.target.checked;
    renderTable();
  });

  // Manual Load live parsers button
  els.loadLiveBtn.addEventListener('click', () => {
    triggerLiveParsers();
  });

  // URL hash share button
  els.shareBtn.addEventListener('click', async () => {
    const hash = encodeYamlHash(state.yaml);
    const shareUrl = window.location.origin + window.location.pathname + hash;
    window.history.replaceState(null, '', hash);
    try {
      await navigator.clipboard.writeText(shareUrl);
      els.shareBtn.textContent = 'Link copied';
    } catch {
      els.shareBtn.textContent = 'Link is in the address bar';
    }
    setTimeout(() => {
      els.shareBtn.textContent = 'Copy share link';
    }, 1800);
  });

  // React to external hash navigation
  window.addEventListener('hashchange', () => {
    const decoded = decodeYamlHash(window.location.hash);
    if (decoded !== null && decoded !== state.yaml) {
      els.editor.value = decoded;
      handleYamlInput(decoded, null);
    }
  });
}

init();
